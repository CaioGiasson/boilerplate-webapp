# Changelog

O que muda para quem usa ou opera o app, por versão. Processo: [`docs/operators/release.md`](docs/operators/release.md).

## [Não lançado]

### Alterado

- `APP_BASE_URL` passa a ser obrigatória em builds de produção, com https (http só para `localhost`). Sem ela o app não inicia: **confira o seu `.env`**.
- Next.js 16, React 19.3 e Node 24. O build de produção usa Turbopack.

### Corrigido

- Atrás de um proxy, o login não responde mais `Invalid origin` e o retorno do Google não leva mais a `0.0.0.0:3000`.
- A imagem Docker de produção volta a iniciar.
- O limite de conexões na `DATABASE_URL` passa a ser `maxPoolSize`. O Prisma recusa `connection_limit` com MongoDB: **troque no seu `.env`**.
- A tela de erro do app volta a cobrir a tela de erro padrão do Next.
- O botão de confirmação em dois passos mantém a confirmação quando recebe um clique de fora.

## [0.1.0] - 2026-10-26

Primeira versão: autenticação, perfil, administração, notificações, PWA, armazenamento de imagens, IA opcional e design system.
