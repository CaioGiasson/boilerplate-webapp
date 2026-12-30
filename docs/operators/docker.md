# Docker (imagem de produção)

Arquivos: [`Dockerfile`](../../Dockerfile), [`.dockerignore`](../../.dockerignore), [`docker-compose.app.yaml`](../../docker-compose.app.yaml). O `docker-compose.yaml` continua sendo só o Mongo de desenvolvimento.

> **Status:** nenhum workflow confere a imagem na PR. Se ela mexe no `Dockerfile` ou no que roda em produção, [confira na sua máquina](#conferir-a-imagem-no-ar). A [release](release.md) ensaia o deploy com ela antes de publicar.

## Decisões

- **Sem `output: 'standalone'`.** A imagem mantém `npm` e `node_modules` de produção porque os scripts de operador e o CronJob (`deploy/cron/`, `npm run cron -- retention-purge`) rodam dentro dela.
- **Debian (`bookworm-slim`), não Alpine.** `sharp` e `argon2` trazem binários nativos para glibc. `openssl` é exigido pelo engine do Prisma.
- **Multi-stage:** `deps` → `build` (`npm run build`: `prisma-merge`, `prisma generate`, `next build`) → `prod-deps` (`npm ci --omit=dev`) → `runtime`. O client Prisma gerado vem do `build`.
- **`node` direto no `CMD`**, não `npm start`: o SIGTERM chega ao app e dispara o [graceful shutdown](graceful-shutdown.md), que pode levar 25 s. Sem o compose, use `--stop-timeout 30`. Use `--init` (o compose já usa `init: true`).
- **`--keepAliveTimeout 75000`** no `CMD` e no `npm start`: o app guarda uma conexão ociosa por mais tempo que o nginx (60 s). Com os 5 s padrão do Node, um envio que caísse numa conexão recém-fechada daria 502.
- **Usuário `node`** (não root). **Healthcheck:** `GET /api/ping`, público e sem banco.
- **Build sem segredos.** O `RUN` do build usa valores falsos só para passar a validação de env; nada disso fica na imagem. Segredos reais entram em **runtime** (`env_file`, secret do orquestrador).
- **`.env` nunca entra na imagem** (`.dockerignore`).
- **`next.config.ts` roda em produção.** Tudo o que ele importa precisa estar em `dependencies` e na imagem; um import de `devDependencies` impede o app de subir. Ferramenta de desenvolvimento não entra nele.

## Subir app + Mongo a partir do repositório

Constrói a imagem na própria máquina, para conferir antes de publicar. **Em servidor, use [`vm.md`](vm.md)**: a imagem vem pronta, porque o build esgota a memória de máquinas pequenas.

```bash
npm run init-project -- --name "Meu Sistema" --env --confirm   # gera .env com segredos aleatórios
npm run mongo:keyfile
# preencha no .env as variáveis da lista abaixo
docker compose -f docker-compose.yaml -f docker-compose.app.yaml up -d --build
docker compose -f docker-compose.yaml -f docker-compose.app.yaml ps
```

O `.env` gerado serve para desenvolvimento. A imagem roda com `NODE_ENV=production` e só sobe com estas variáveis preenchidas: `APP_BASE_URL`, `SPACES_ACCESS_KEY_ID`, `SPACES_SECRET_ACCESS_KEY`, `EMAIL_PROVIDER=brevo`, `EMAIL_FROM` e `BREVO_API_KEY`. Só para ver a imagem no ar, valores falsos bastam; o envio de e-mail e o upload não vão funcionar.

No compose, `DATABASE_URL` é sobrescrito para `mongo1:27017` (o `.env` aponta para `localhost`, que só vale no host), com o banco `MONGO_DATABASE`. A senha do Mongo no `.env` precisa ser segura para URL; a gerada pelo `init-project` já é.

Sincronize o schema com `docker compose -f docker-compose.yaml -f docker-compose.app.yaml exec app node_modules/.bin/prisma db push --skip-generate` e, em seguida, o mesmo comando com `node scripts/ensure-indexes.mjs` no fim ([motivo](prisma-indexes.md#índices-que-o-prisma-não-declara)).

## Conferir a imagem no ar

```bash
npm run smoke:image
```

Faz requisições com os cabeçalhos de um proxy HTTPS (`Host`, `X-Forwarded-*`), confere que o redirecionamento da raiz não aponta para o endereço interno, que o login aceita a origem pública e recusa as outras, e roda um script de operador dentro do container, que lê o banco. Se o container não ficar saudável, veja `docker compose -f docker-compose.yaml -f docker-compose.app.yaml logs app`: o motivo mais comum é variável obrigatória ausente.

## Variáveis em runtime

As mesmas do `.env.example`. Em produção: `ENVIRONMENT=prod`, `EMAIL_PROVIDER=brevo` (+ `BREVO_API_KEY`, `EMAIL_FROM`), `APP_BASE_URL` com a origem pública (HTTPS) e `SPACES_*`. O boot recusa subir sem `APP_BASE_URL`, sem as de `SPACES_*` e sem as de e-mail.

`APP_BASE_URL` é a origem que o navegador vê, sem barra no fim. O app não a deduz da requisição: dentro do container a URL é `http://0.0.0.0:3000`, e o `X-Forwarded-Host` pode ser forjado. Um valor errado faz o login responder 403 (`Invalid origin`). `http` só passa para `localhost`, `127.0.0.1` ou `[::1]`, e só com `ENVIRONMENT` diferente de `prod`.

## Scripts de operador e cron na imagem

```bash
docker compose -f docker-compose.yaml -f docker-compose.app.yaml exec app npm run cron -- retention-purge --dry-run
```

O manifesto [`deploy/cron/cronjob-retention-purge.yaml`](../../deploy/cron/cronjob-retention-purge.yaml) usa esta imagem (`workingDir: /app`).

## Limites conhecidos

- Uma instância apenas ([`docs/known-issues/scalability.md`](../known-issues/scalability.md)).
- `.next/cache` fica dentro do container; reinicia vazio.
