# Demo local e prints das telas

Sobe o app inteiro com dados fictícios, sem `.env`, Docker, chave nem conta externa. Serve para mostrar o app, testar um fluxo e tirar prints. Tudo fica em memória e some ao encerrar.

```bash
npm install
npm run demo
```

O terminal mostra os endereços, as contas (um usuário e um admin) e a senha. `Ctrl+C` encerra.

- **App:** `http://localhost:3110`. Outra porta: `DEMO_PORT=3120 npm run demo` (usa também a seguinte, para os serviços simulados).
- **E-mails:** `http://127.0.0.1:3111`. Todo e-mail que o app envia aparece ali, com o link de confirmar a conta ou trocar a senha.
- **MongoDB:** na primeira vez, um MongoDB 7 é baixado e guardado em cache. Sem acesso a `fastdl.mongodb.org`, aponte um `mongod` já instalado: `MONGOMS_SYSTEM_BINARY=/caminho/do/mongod npm run demo`.
- **`npm run dev` ao mesmo tempo:** não dá. O Next aceita um servidor de desenvolvimento por pasta; encerre o outro antes.

A demo recusa `NODE_ENV=production` e `ENVIRONMENT=prod`. Ela também ignora o `.env` e as variáveis do terminal que o app usa: o banco e os serviços de verdade nunca são alcançados.

## O que é simulado

| Serviço                 | Na demo                                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-mail (Brevo)          | Vai para a caixa de entrada local                                                                                                                                               |
| Imagens (S3)            | Ficam na memória; enviar, ver, trocar e apagar funciona                                                                                                                         |
| Login do Google         | Uma página local deixa escolher uma conta da demo ou digitar um e-mail                                                                                                          |
| IA (Anthropic e OpenAI) | Responde sempre a mesma frase, inteira ou em partes                                                                                                                             |
| Notificação (push)      | As chaves são geradas na hora, mas a entrega é a real do navegador (Google, Mozilla ou Apple) e precisa de internet. O sino não                                                 |
| Compras (Stripe)        | Uma página local faz o papel da Stripe: pagar com cartão ou Pix. Em `http://127.0.0.1:3111/stripe` dá para confirmar o Pix, abrir contestação e entrar no portal de quem assina |
| Captcha                 | Desligado: o widget da Cloudflare precisa de internet                                                                                                                           |

O código do app é o mesmo de produção: só os endereços mudam. Os serviços simulados estão em `scripts/lib/fakeServices.cjs` e também atendem os [testes E2E](e2e.md).

## Prints das telas

```bash
npx playwright install chromium   # uma vez
npm run demo:screenshots
```

Sobe a demo, fotografa cada tela em desktop e celular, claro e escuro, grava em `demo-screenshots/` (fora do Git) e encerra. Para usar um Chrome já instalado, defina `CHROMIUM_PATH` com o caminho do executável.

| Opção         | Exemplo                                                                      |
| ------------- | ---------------------------------------------------------------------------- |
| `--screens`   | `npm run demo:screenshots -- --screens=home,profile`                         |
| `--viewports` | `--viewports=mobile` (`desktop`, `mobile`)                                   |
| `--themes`    | `--themes=dark` (`light`, `dark`)                                            |
| `--locale`    | `--locale=en` (`pt`, `en`, `es`); os dados de exemplo continuam em português |
| `--out`       | `--out=/tmp/prints`                                                          |

## Armazenamento S3 local no `npm run dev`

Para desenvolver com um S3 de verdade, com assinatura conferida e arquivos que ficam entre uma execução e outra, o Compose traz o [Versity Gateway](https://github.com/versity/versitygw):

1. No `.env`:

    ```bash
    SPACES_ENDPOINT="http://127.0.0.1:7070"
    SPACES_BUCKET="app"
    SPACES_ACCESS_KEY_ID="local"
    SPACES_SECRET_ACCESS_KEY="uma-senha-local"
    SPACES_PUBLIC_BASE_URL=""
    ```

2. `docker compose --profile storage up -d`

O bucket é criado na subida. Se a porta 7070 estiver em uso, defina `STORAGE_PORT` e use a mesma em `SPACES_ENDPOINT`. É só para desenvolvimento: com `ENVIRONMENT=prod` o app recusa armazenamento por `http://`, e dentro do container do app `127.0.0.1` seria o próprio container.

## Acrescentar dados e telas

- **Dados:** `seedDemo`, em `scripts/lib/demoData.mjs`. Crie os registros com o Prisma e use só nomes fictícios e e-mails `@example.test`.
- **Tela nos prints:** uma linha em `scripts/lib/demoScreens.mjs` com nome, caminho e, se precisar entrar antes, a conta (`as: 'user'` ou `'admin'`).
- **Variável nova no app:** declare-a no `.env.example`, mesmo comentada. É assim que a demo sabe que deve ignorar o valor do seu `.env`. Se o app não sobe sem ela, dê um valor em `scripts/lib/demoEnv.cjs`.
- **Serviço externo novo:** o endereço precisa ser configurável. Acrescente a resposta simulada em `fakeServices.cjs` e o endereço em `demoEnv.cjs`.
