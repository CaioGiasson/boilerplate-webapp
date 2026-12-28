# Deploy numa VM, sem build

A VM só precisa de **Docker com o plugin compose** (2.24 ou mais novo), de um **nginx** e do `curl`, em x86-64. Não precisa do repositório nem de Node. A imagem sai pronta da [release](release.md), acionada à mão; o merge na `main` não publica nada.

A versão nova sobe **ao lado** da atual, é testada sem visitas e só então recebe o tráfego. Se algo falhar, a anterior continua no ar. Os porquês: [ADR-016](../adr/016-blue-green-deploy.md). Para levar isto a outro projeto: [`replicate-deploy.md`](replicate-deploy.md).

| Arquivo de [`deploy/vm/`](../../deploy/vm/) | O que é                                                         | Muda por projeto?       |
| ------------------------------------------- | --------------------------------------------------------------- | ----------------------- |
| `app.sh`                                    | Os comandos deste guia                                          | Não                     |
| `blue-green.sh`                             | A troca entre os dois slots                                     | Não                     |
| `auto-update.sh`                            | O timer que instala cada release                                | Não                     |
| `database.sh`                               | Backup, migração e índices do MongoDB                           | Só se o banco for outro |
| `project.sh`                                | Rotas de teste, prazos, memória mínima e variáveis obrigatórias | **Sim**                 |
| `compose.yaml`                              | Dois slots do app e o MongoDB                                   | Raramente               |

Nome, imagem, endereço e portas ficam no `.env` da VM. O modelo do site é [`deploy/nginx/app.conf.example`](../../deploy/nginx/app.conf.example).

## Primeira vez

Precisa de uma release já publicada. Entre com um usuário do grupo `docker` que tenha `sudo`.

```bash
sudo apt-get install -y nginx certbot curl
docker login ghcr.io -u <seu usuário>   # só se o pacote for privado
mkdir meu-app && cd meu-app
docker run --rm --pull=always ghcr.io/voce/meu-app:latest tar -cC deploy/vm . | tar -x --no-same-owner
./app.sh prepare ghcr.io/voce/meu-app
vi .env
./app.sh update
```

- O login usa um [token clássico](https://github.com/settings/tokens/new?scopes=read:packages) que só tenha `read:packages`. Quando ele vence, a VM para de baixar; o app no ar não é afetado.
- O `prepare` cria o `.env` com senhas aleatórias e duas portas tiradas do nome do projeto, e lista o que falta preencher. Ele não altera um `.env` que já existe. Se uma porta estiver ocupada, troque `SERVER_PORT` e `SLOT_B_PORT`.
- **Guarde uma cópia do `.env` fora da VM.** Sem a `TWO_FACTOR_ENCRYPTION_KEY`, se você a usar, quem tem 2FA não entra mais.
- O app só responde em `127.0.0.1`, e o banco não tem porta na VM.

Depois, com o DNS já apontando para a VM, o site e o certificado:

```bash
./app.sh site http     # só a porta 80; no fim, mostra o comando do certbot
sudo certbot ...       # o comando que apareceu
./app.sh site https
```

O `site https` pode ser repetido quando o modelo mudar numa release. Ele troca o arquivo inteiro: um ajuste seu no site (a Cloudflare, por exemplo) precisa ser refeito, ou vai para o modelo no repositório. Se o nginx recusar, volta o arquivo anterior. Detalhes do proxy: [`reverse-proxy.md`](reverse-proxy.md).

## Dia a dia

| Comando                                     | O que faz                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `./app.sh update`                           | Instala a última release                                                                  |
| `./app.sh update --confirm-migration`       | O mesmo, parando o app para [renomear ou apagar dados](db-migrate.md)                     |
| `./app.sh rollback`                         | Volta para a versão que estava no ar antes da última troca                                |
| `./app.sh rollback v12`                     | Vai para uma release, pelo número. Aceita também o SHA completo                           |
| `./app.sh auto-update install`              | Liga a [atualização automática](#atualização-automática)                                  |
| `./app.sh status`                           | Versões, containers e testes das dependências                                             |
| `./app.sh compose logs -f app`              | `docker compose`, com `app` no lugar do slot em uso                                       |
| `./app.sh backup`                           | Copia o banco para `backups/`                                                             |
| `./app.sh restore <arquivo> --confirm=<db>` | Para o app, faz um backup do estado atual e restaura. Sem `--confirm` só mostra o destino |

O `update`:

1. Baixa a `latest` e troca os arquivos da pasta pelos da imagem nova. Ele mantém `.env`, `backups/` e `compose.override.yaml`.
2. Faz um backup do banco (guarda os 5 últimos), [migra os dados](db-migrate.md) e ajusta coleções e índices, com o site no ar.
3. Sobe a versão no slot livre e a testa: commit, banco, Spaces, sessão e página inicial.
4. Aponta o nginx para ela e confere pelo endereço público.
5. O slot antigo termina o que começou e para ([`graceful-shutdown.md`](graceful-shutdown.md)).

- Ele para antes de mudar qualquer coisa se faltar memória para o segundo app (600 MB, em `project.sh`), se o `nginx -t` falhar, mesmo por causa de outro site, ou se a configuração do banco tiver mudado.
- Se o SSH cair, o deploy segue até o fim. O que ele disse está em `deploy.log`.
- **O `rollback` troca o app e refaz os índices, mas não os dados.** O que a versão nova gravou continua lá. Ele recusa versões anteriores à última [migração confirmada](db-migrate.md), que não funcionariam com o banco atual, e só avisa se o Spaces estiver fora do ar.
- Por alguns segundos as duas versões usam o mesmo banco. Mudança que a antiga não entende leva [duas releases](db-migrate.md).
- **Mudou o `.env`?** Rode o `update`: mesmo sem versão nova, ele sobe o outro slot com os valores novos. `docker restart` não relê o arquivo. Se você fez um `rollback`, use `rollback` com o número da versão no ar, porque o `update` traria a retirada de volta. A senha do MongoDB não se troca por aqui.
- `curl -s https://seu-dominio/api/ready` diz o commit que está atendendo.

Se o `db push` falhar, leia o motivo no log. O mais comum são dados que não cabem num índice novo, como dois registros com o mesmo valor num campo que passou a ser único.

O MongoDB não se atualiza com o app. De tempos em tempos, aplique as correções da versão 7.0, com uma pausa de alguns segundos:

```bash
./app.sh backup && ./app.sh compose pull mongo1 && ./app.sh compose up -d --wait mongo1
```

## Atualização automática

Nasce desligada. Ligue uma vez, com o site já no ar:

```bash
./app.sh auto-update install
```

A partir daí a VM confere a cada minuto se há uma release nova e roda o `update` sozinha: **publicar uma release passa a colocá-la no ar.** O GitHub não tem acesso à VM.

O `install` cria um timer do systemd e, para quem não é root, uma regra em `/etc/sudoers.d/` que dispensa a senha só nos seis comandos que trocam o slot no nginx.

- `./app.sh auto-update status` diz se está ligada e como terminou a última tentativa. **Nada avisa sozinho quando ela falha.**
- `pause` suspende e `resume` volta. O `restore` pausa sozinho.
- Cada release é tentada **uma vez só**. Se falhar, a anterior continua no ar e o motivo fica em `deploy.log`. Para tentar de novo: `update`.
- A versão retirada com `rollback` não volta sozinha; a próxima release é instalada.
- Release que renomeia ou apaga dados espera o `update --confirm-migration`.
- Falta de memória, falha no download, erro no nginx ou Spaces fora do ar não gastam a tentativa: ela se repete a cada minuto, e o `status` mostra o problema.
- Se o `deploy.log` mostrar que o `sudo` pediu senha, os comandos liberados mudaram: repita o `install`.

Para desligar de vez, troque `meu-app` pelo `COMPOSE_PROJECT_NAME`:

```bash
sudo systemctl disable --now meu-app-auto-update.timer
sudo rm /etc/sudoers.d/meu-app-deploy
```

## Backup

Os cuidados de [`backup.md`](backup.md) valem aqui: o arquivo tem dados pessoais, não é cifrado e fica na mesma máquina. Leve-o para fora. Para agendar, com `crontab -e`:

```cron
0 4 * * * cd /caminho/meu-app && ./app.sh backup
30 4 * * * cd /caminho/meu-app && ./app.sh compose exec -T app npm run cron -- retention-purge --confirm
```

A segunda linha é a [limpeza de retenção](retention.md). Só os backups feitos pelo `update` são apagados sozinhos; defina por quanto tempo os outros ficam.

### Depois de restaurar

O banco fica igual ao do arquivo: o que foi criado ou gravado depois do backup some, e uma cópia do estado anterior fica em `backups/antes-de-restaurar-*`. O app fica parado até você abri-lo. Antes disso, siga [Depois de restaurar](backup.md#depois-de-restaurar), com estas diferenças: o `JWT_SECRET` novo vai no `.env` da pasta, e os comandos `npm run …` rodam com `./app.sh compose run --rm app npm run …`. Mudou o `.env`? Abra com o `update`, e não com o `compose start app`. No fim, `./app.sh auto-update resume`, se ela estava ligada.

### Recuperar numa VM nova

Copie os arquivos da imagem como na primeira vez, ponha na pasta o `.env` guardado e o backup, e rode o `restore` com `--confirm` antes do primeiro `update`. Os passos de [Depois de restaurar](#depois-de-restaurar) usam a imagem que o `update` instala: troque o `JWT_SECRET` antes dele, e faça o resto logo depois, antes de apontar o DNS para a VM. Deixe a VM antiga desligada: as duas usariam o mesmo bucket.

## Se o site sair do ar

```bash
./app.sh status
./app.sh compose logs --tail=200 app
tail -n 100 deploy.log
df -h / && free -m
sudo nginx -t
```

| O que aparece                              | O que fazer                                                                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| O `rollback` recusa por falta de memória   | A versão no ar pode ser a causa: `./app.sh compose stop app` e repita, com o site parado enquanto isso                           |
| Começou logo depois de uma release         | `./app.sh rollback`. Se ele recusar por causa de uma migração, siga o que ele mostra: é preciso restaurar o backup de antes dela |
| Slot "PARADO, e é o que recebe as visitas" | `./app.sh compose start app`. Se cair de novo, veja o log                                                                        |
| `mongo1` parado ou `unhealthy`             | `./app.sh compose logs --tail=200 mongo1` e, depois, `./app.sh compose start mongo1`                                             |
| Disco cheio                                | `docker system df` e `du -sh backups`. Nunca apague volumes                                                                      |
| `nginx -t` com erro                        | Corrija o arquivo que ele aponta; pode ser de outro site                                                                         |

## Dois ambientes na mesma VM

Use pastas separadas e dê um nome ao segundo: `./app.sh prepare ghcr.io/voce/meu-app meu-app-teste`. Domínio, bucket e chaves também precisam ser outros: a limpeza de retenção de um apagaria arquivos do outro. Os dois seguem a mesma `latest`; pause ou não ligue a atualização automática no que deve ficar para trás.

## Quem usava a versão anterior do `app.sh`

Até a chegada dos dois slots, o app era um container só, ou usava o `./app.sh blue-green on`. Uma vez:

1. Se o blue/green antigo estiver ligado, rode `./app.sh blue-green off` **antes** de copiar os arquivos novos.
2. Publique uma [release](release.md) com esta versão e copie os arquivos da imagem, como em [Primeira vez](#primeira-vez). O `.env` e os backups não mudam.
3. `./app.sh setup-proxy`. Ele acha o site do nginx que aponta para a `SERVER_PORT`, passa a ler dali o slot em uso e volta sozinho se o nginx recusar.
4. `./app.sh update`. A primeira troca já é sem interrupção. Apague `compose.blue-green.yaml` e `proxy/`, se existirem.

## Conferir antes de publicar

`npm run smoke:vm -- <imagem local>` ensaia tudo isto numa pasta vazia, com nginx, registro e armazenamento falsos e visitas o tempo todo: um pedido perdido reprova. A imagem precisa ser construída antes (`docker build -t app:ci .`). Roda em toda release; na PR, [rode na sua máquina](pr-checks.md). Um ensaio interrompido deixa restos no Docker: o seguinte os apaga sozinho, e `npm run smoke:vm -- --clean` só apaga. Com outro ensaio rodando, os dois comandos param sem mexer nele. O ensaio não cobre o `site`, o `auto-update install` nem o `sudo`: confira-os na primeira VM.
