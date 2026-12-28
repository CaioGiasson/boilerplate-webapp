# Levar o deploy a outro projeto

O método: a `main` acumula PRs, uma [release](release.md) acionada à mão publica a imagem, e a [VM](vm.md) a instala ao lado da atual, testa e troca, sem interromper. Os porquês estão na [ADR-016](../adr/016-blue-green-deploy.md).

Escolha o seu caso: [projeto novo](#projeto-novo), [projeto que saiu deste boilerplate](#projeto-que-já-saiu-do-boilerplate) ou [outro app](#app-que-não-saiu-do-boilerplate).

## Projeto novo

Os arquivos já vêm prontos e sem nome de projeto: a imagem se chama `ghcr.io/<dono>/<repositório>`, e o resto sai do `.env` da VM.

1. **Repositório privado?** Os minutos do GitHub são limitados. [Cadastre um runner próprio](self-hosted-runner.md) e crie a variável `RUNNER` com `self-hosted`. Em repositório público, não faça isso: fique no `ubuntu-latest`.
2. Confira [`deploy/vm/project.sh`](../../deploy/vm/project.sh): a página que precisa abrir, a memória mínima e as variáveis obrigatórias.
3. [Publique a primeira release](release.md#publicar-uma-release), ainda sem a variável `APP_BASE_URL`.
4. [Instale a VM](vm.md#primeira-vez).
5. Crie a variável `APP_BASE_URL`. Dali em diante, a release só fica verde quando o site responde com ela.
6. Siga a [lista final](#antes-de-considerar-pronto).

## Projeto que já saiu do boilerplate

Copie do boilerplate, nos mesmos caminhos:

- [ ] `deploy/vm/` inteira e `deploy/nginx/app.conf.example`. Apague `deploy/vm/compose.blue-green.yaml` e `deploy/vm/proxy/`, se existirem
- [ ] `.github/workflows/release.yml` e `.github/scripts/release.cjs`. Apague `publish.yml`: com ele, todo merge iria ao ar
- [ ] `scripts/release/`, `scripts/db-migrate.mjs`, `scripts/lib/dbMigration.cjs` e `scripts/smoke-vm.mjs`
- [ ] `src/app/api/ready/route.ts`, a função `pingDatabase` de `src/managers/Db.manager.ts` e o contrato da rota em `requests/` e `docs/openapi.yaml`
- [ ] No `package.json`, os scripts `db:migrate` e `smoke:vm`
- [ ] No `Dockerfile`, a cópia de `deploy/vm` e o bloco `APP_COMMIT`
- [ ] Os testes `numberedRelease`, `dbMigration` e `ready.route`, e os guias `vm`, `release`, `db-migrate`, `self-hosted-runner` e este

Depois ajuste o que o projeto mudou: serviços a mais no `compose.yaml`, `project.sh` e o modelo do nginx (tamanho de upload, prazos). Rode `npm run smoke:vm` antes do merge.

Se a VM já está no ar com o `app.sh` antigo, siga [Quem usava a versão anterior](vm.md#quem-usava-a-versão-anterior-do-appsh). Se está no ar de outro jeito, veja [abaixo](#o-app-já-está-no-ar-de-outro-jeito).

## App que não saiu do boilerplate

O app precisa ter:

- [ ] Uma imagem Docker que atende em uma porta HTTP, recebe a configuração por variáveis de ambiente e tem o `tar`: é com ele que a VM extrai os arquivos do deploy (imagens `scratch` e distroless não têm).
- [ ] `GET /api/ready`, público, com 200 só quando o app e o banco respondem, e um JSON com `"commit": "<SHA>"`, na raiz ou dentro de `data`. Outro caminho: `READY_PATH` em `project.sh` e a URL no job "No ar" do `release.yml`.
- [ ] Uma página que responda 200 sem redirecionar (`PAGE_PATH`).
- [ ] Encerramento limpo: ao receber SIGTERM, termina os pedidos e sai dentro do `stop_grace_period`. O sinal precisa chegar ao processo; com `npm start`, pode não chegar.
- [ ] Conexões ociosas abertas por mais de 60 s, o tempo em que o nginx as guarda: no Next, `--keepAliveTimeout 75000`; em outro servidor Node, `server.keepAliveTimeout = 75000`. Com os 5 s padrão do Node, um envio pode dar 502.
- [ ] Duas versões ao mesmo tempo no mesmo banco, por alguns minutos, e filas que aguentem dois apps sem repetir o trabalho.
- [ ] Arquivos enviados fora do container.

Copie os mesmos arquivos de cima, menos os que são do código do boilerplate, e troque:

| Arquivo                         | O que trocar                                                                                                                     |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `deploy/vm/project.sh`          | Tudo, inclusive `check_slot`, que hoje chama `npm run healthcheck`                                                               |
| `deploy/vm/database.sh`         | Se o banco não for MongoDB com Prisma: o conteúdo das funções listadas no começo do arquivo                                      |
| `deploy/vm/compose.yaml`        | A porta interna do app, o serviço do banco e a `DATABASE_URL`. Mantenha `app-a`, `app-b` e as tags `slot-a` e `slot-b`           |
| `deploy/vm/app.sh`              | `IMAGE_BUNDLE`, se os arquivos não ficarem em `/app/deploy/vm`; as variáveis que o `prepare` cria; e o `healthcheck` do `status` |
| `.env.example`                  | As variáveis do app. O `Dockerfile` o copia para junto dos arquivos do deploy                                                    |
| `.github/workflows/release.yml` | O passo do ensaio, que depende do `smoke-vm.mjs`: apague-o ou troque por um teste da sua imagem                                  |

No `.gitattributes`, `*.sh text eol=lf`: com quebra de linha do Windows, os scripts não rodam na VM.

## O app já está no ar de outro jeito

O que decide é o banco, porque o `compose.yaml` traz o dele:

- **O banco é outro (externo, ou de outra pasta):** a primeira troca tem uma pausa. Faça o backup, pare o app antigo, instale numa pasta nova com portas livres, restaure o banco e só então aponte o site. Escolha um horário calmo e guarde o jeito antigo até conferir tudo.
- **O app antigo já é o serviço `app` deste mesmo compose, com o mesmo `COMPOSE_PROJECT_NAME`:** valem o `setup-proxy` e a troca sem interrupção, como em [Quem usava a versão anterior](vm.md#quem-usava-a-versão-anterior-do-appsh).

## Antes de considerar pronto

- [ ] Uma segunda release foi instalada, e o `rollback` voltou para a primeira.
- [ ] Uma versão que não inicia foi recusada, e o site continuou no ar.
- [ ] Depois do `rollback`, o timer não reinstalou a versão retirada.
- [ ] A VM foi reiniciada, e o site e o timer voltaram.
- [ ] Um backup do banco foi restaurado em outro lugar, e há uma cópia do `.env` fora da VM.
- [ ] Está anotado no projeto onde ficam VM, usuário, pasta, domínio, runner e backup. Em repositório público, anote em outro lugar.
