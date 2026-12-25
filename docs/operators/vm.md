# Deploy numa VM, sem build

A VM só precisa de **Docker com o plugin compose** e de um nginx, em x86-64 (a imagem não é construída para ARM). Não precisa do repositório, de Node nem de memória para compilar: o GitHub constrói a imagem, e a VM baixa pronta.

Arquivos: [`deploy/vm/`](../../deploy/vm/) (`app.sh`, `compose.yaml` e, para a troca sem interrupção, `compose.blue-green.yaml` e `proxy/`), [`deploy/nginx/app.conf.example`](../../deploy/nginx/app.conf.example) e o workflow [`publish.yml`](../../.github/workflows/publish.yml).

## De onde vem a imagem

Cada commit que entra na `main` publica `ghcr.io/<dono>/<repositório>:<sha do commit>` e atualiza `latest`, depois de ensaiar o deploy inteiro com ela. A imagem não leva segredo nenhum: eles ficam no `.env` da VM.

Se o pacote for privado, a VM precisa entrar no registro uma vez, com um [token clássico](https://github.com/settings/tokens/new?scopes=read:packages) que só tenha `read:packages`. Quando ele vence, o `update` para de baixar; o app no ar não é afetado.

```bash
docker login ghcr.io -u <seu usuário>
```

## Primeira vez

```bash
mkdir meu-app && cd meu-app
docker run --rm --pull=always ghcr.io/voce/meu-app:latest tar -cC deploy/vm . | tar -x --no-same-owner
./app.sh prepare ghcr.io/voce/meu-app
vi .env
./app.sh update
```

- O segundo comando copia para a pasta o `app.sh`, os arquivos do compose, a pasta `proxy/`, o `.env.example` e o `nginx.conf.example` que estão dentro da imagem.
- O `prepare` cria o `.env` com senhas aleatórias e lista o que falta preencher. Rode de novo quando quiser conferir; ele não altera um `.env` que já existe. Para dois ambientes na mesma VM, use pastas separadas e dê um nome ao segundo: `./app.sh prepare ghcr.io/voce/meu-app meu-app-teste`, com outra `SERVER_PORT`.
- **Guarde uma cópia do `.env` fora da VM.** Sem a `TWO_FACTOR_ENCRYPTION_KEY`, se você a usar, quem tem 2FA não entra mais.
- O app responde em `127.0.0.1:3000` (`SERVER_PORT` no `.env`). O banco não tem porta na VM.

Depois, o nginx: ajuste o domínio, os certificados e a porta em `nginx.conf.example`, copie para a pasta de sites do nginx e recarregue com `sudo nginx -t && sudo nginx -s reload`. Detalhes: [`reverse-proxy.md`](reverse-proxy.md).

## Dia a dia

| Comando                                     | O que faz                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `./app.sh update`                           | Baixa a versão mais nova, ajusta coleções e índices ao schema dela e troca o app          |
| `./app.sh update <sha>`                     | O mesmo, com uma versão escolhida                                                         |
| `./app.sh rollback`                         | Volta para a versão anterior. Rodar de novo desfaz a volta                                |
| `./app.sh blue-green on`                    | Liga a [troca sem interrupção](#troca-sem-interrupção-bluegreen); `off` desliga           |
| `./app.sh backup`                           | Copia o banco para `backups/`                                                             |
| `./app.sh restore <arquivo> --confirm=<db>` | Para o app, faz um backup do estado atual e restaura. Sem `--confirm` só mostra o destino |

- A troca deixa o app fora do ar por alguns segundos, a menos que a [troca sem interrupção](#troca-sem-interrupção-bluegreen) esteja ligada.
- Se a versão nova não ficar saudável em 3 minutos, o `update` volta sozinho para a que estava no ar e mostra o log.
- **O `rollback` troca o app e refaz os índices, mas não os dados.** O que a versão nova gravou continua lá. Antes de uma versão que muda dados, rode `./app.sh backup`.
- O `update` apaga da VM as imagens antigas do app e guarda a atual e a anterior.
- Mudou o `.env`? Aplique com `docker compose up -d --wait`.
- O `app.sh`, os arquivos do compose e a pasta `proxy/` não se atualizam sozinhos. Quando o changelog avisar, repita o comando que os copia da imagem; ele não mexe no `.env` nem nos backups.

Se o `update` parar em "O banco não aceitou o schema", leia o motivo no log. O mais comum são dados que não cabem num índice novo, como dois registros com o mesmo valor num campo que passou a ser único. O app anterior segue no ar; corrija os dados e repita.

O MongoDB não se atualiza com o app. De tempos em tempos, aplique as correções da versão 7.0:

```bash
./app.sh backup && docker compose pull mongo1 && docker compose up -d --wait
```

### Troca sem interrupção (blue/green)

Opcional. Ligue uma vez, e o `update` e o `rollback` deixam de tirar o app do ar:

```bash
./app.sh blue-green on
```

Um nginx pequeno, em container, passa a ocupar a `SERVER_PORT`. O nginx da máquina não muda. A cada troca:

1. A versão nova sobe **ao lado** da que está no ar e tem 3 minutos para ficar saudável. Se falhar, ela é apagada, e quem visita não percebe.
2. O nginx do container passa a mandar as visitas para ela.
3. A antiga termina os pedidos em andamento (até 30 s) e sai.

O `rollback` faz o mesmo caminho com a versão anterior, que já está na máquina: leva o tempo de o app iniciar.

Precisa do plugin compose 2.24 ou mais novo (`docker compose version`). Antes de ligar, saiba que:

- Durante a troca há **dois apps na memória**. Numa VM justa, o sistema pode matar um processo, e pode ser o banco. Confira com `free -m` se sobra o que o app usa em `docker stats`.
- Por alguns segundos as duas versões usam o mesmo banco, e os índices da nova são criados antes da troca. Mudança que a versão antiga não entende (campo renomeado, por exemplo) vai em duas versões: a primeira acrescenta, a segunda remove.
- Ligar e desligar causam uma pausa curta, porque a porta muda de dono.
- Depois de mudar o `.env`, de um `docker compose down` ou de uma troca interrompida, use `./app.sh update <versão no ar>` (o `APP_TAG` do `.env`), e não `docker compose up`: só o `app.sh` diz ao nginx qual container recebe as visitas.
- O nginx do container não se atualiza com o app. De tempos em tempos: `docker compose pull proxy && docker compose up -d --no-deps --wait proxy`, com uma pausa de um segundo.

### Backup

Os cuidados de [`backup.md`](backup.md) valem aqui: o arquivo tem dados pessoais, não é cifrado e fica na mesma máquina. Leve-o para fora. Para agendar, com `crontab -e`:

```cron
0 4 * * * cd /caminho/meu-app && ./app.sh backup
30 4 * * * cd /caminho/meu-app && docker compose exec -T app npm run cron -- retention-purge --confirm
```

A segunda linha é a [limpeza de retenção](retention.md). Os backups não são apagados sozinhos: defina por quanto tempo ficam.

### Depois de restaurar

O app fica parado até você abri-lo. Antes disso, siga [Depois de restaurar](backup.md#depois-de-restaurar), com estas diferenças: o `JWT_SECRET` novo vai no `.env` da pasta, e os comandos `npm run …` rodam com `docker compose run --rm app npm run …`. O `prisma:push` já é feito pelo `./app.sh update <versão>` que abre o app.

### Recuperar numa VM nova

Copie os arquivos da imagem como na primeira vez, ponha na pasta o `.env` guardado e o backup, e rode o `restore` com `--confirm` antes do primeiro `update`.

## Scripts de operador

```bash
docker compose exec app npm run jobs:status
```

## Conferir antes de publicar

`npm run smoke:vm -- <imagem local>` ensaia tudo isto numa pasta vazia, com um registro local: instalar, atualizar, voltar, uma versão que não sobe, a troca sem interrupção com pedidos contínuos, backup e restauração. Roda no CI em toda PR.
