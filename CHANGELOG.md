# Changelog

O que muda para quem usa ou opera o app, por versão. Processo: [`docs/operators/release.md`](docs/operators/release.md).

## [Não lançado]

### Adicionado

- Deploy na VM sem interrupção: a versão nova sobe ao lado da atual, é testada e só então recebe visitas; se falhar, a anterior continua. Com `./app.sh auto-update install`, a VM instala cada release sozinha. Todo `update` faz antes um backup do banco. **Ao atualizar uma VM**, siga [Quem usava a versão anterior do `app.sh`](docs/operators/vm.md#quem-usava-a-versão-anterior-do-appsh).
- Release numerada (`v1`, `v2`…), acionada à mão, com a lista de PRs e volta por número: `./app.sh rollback v12` ([`docs/operators/release.md`](docs/operators/release.md)).
- `npm run db:migrate`: migração de dados em toda atualização; o que renomeia ou apaga espera confirmação ([`docs/operators/db-migrate.md`](docs/operators/db-migrate.md)).
- `GET /api/ready`: commit em execução e se o banco responde.
- Release em um PC seu, com a variável `RUNNER`, só em repositório privado ([`docs/operators/self-hosted-runner.md`](docs/operators/self-hosted-runner.md)).
- Guia para levar o mesmo deploy a outro projeto ([`docs/operators/replicate-deploy.md`](docs/operators/replicate-deploy.md)).
- Buscadores: endereço único, idiomas alternativos, Open Graph e dados estruturados nas páginas públicas, e `npm run indexnow` para avisar Bing e outros. **Ao atualizar**, toda página fora de `src/constants/publicPages.ts` passa a sair com `noindex`: se o seu projeto tem outras páginas públicas, ponha nessa lista e use `buildPublicPageMetadata` em cada uma ([`docs/operators/seo.md`](docs/operators/seo.md)).
- Métricas de visita sem cookies com o Umami, desligadas por padrão: `ANALYTICS_SCRIPT_URL` e `ANALYTICS_WEBSITE_ID`. Sem elas nenhum script externo é carregado.
- Assinaturas com a Stripe, na mesma loja e com as mesmas chaves: planos por mês ou por ano, com troca de plano, cancelamento e cartão no portal da Stripe. Excluir ou banir uma conta cancela a renovação. Os planos de exemplo dão espaço. **Ao atualizar**, rode `npm run prisma:push` antes de subir a versão. Os planos de exemplo aparecem na loja quando a Stripe está ligada: ajuste `src/constants/plans.ts` antes ([`docs/operators/billing.md`](docs/operators/billing.md#assinaturas)).
- Compras únicas com a Stripe, desligadas por padrão: loja em `/store` com cartão e Pix, entrega que não se repete nem se perde quando o aviso falha, e reembolso total ou parcial em `/admin`. O produto de exemplo é espaço extra. **Ao atualizar**, rode `npm run prisma:push` antes de subir a versão ([`docs/operators/billing.md`](docs/operators/billing.md)).
- Moderação, desligada por padrão: denúncia, remoção com motivo, recurso e banimento de contas, com fila em `/admin`. Quem é removido recebe o aviso e pode recorrer sem entrar; toda decisão fica na auditoria. **Ao atualizar**, rode `npm run prisma:push` antes de subir a versão ([`docs/operators/moderation.md`](docs/operators/moderation.md)).
- Regras para manter os arquivos de contexto (`CONTEXT*.md`, `AGENTS.md`) corretos e curtos, com teste de tamanho, caminhos e inventário, e passo a passo para projetos derivados ([`docs/guidelines/CONTEXT_FILES.md`](docs/guidelines/CONTEXT_FILES.md)). **Ao atualizar** um projeto que já tem arquivos maiores, siga a seção "Projeto que já existe".
- Desvincular o Google pelo perfil, com a senha e aviso por e-mail. Depois disso, vincular de novo pede a senha.
- Login restrito, desligado por padrão: `npm run restrict-login -- on` deixa entrar só admins e quem `npm run user-allow` liberou, e fecha o cadastro. `npm run promote-admin` cria o primeiro admin. Vale na hora, sem reiniciar nem mexer no `.env` ([`docs/operators/login-access.md`](docs/operators/login-access.md)).
- Sessões do perfil com o navegador e o sistema de cada aparelho, como `Chrome · Windows`, no lugar de um código. As que já estavam abertas mostram o código até a pessoa entrar de novo.
- Fila de envio de vários arquivos, com progresso, cancelar e tentar de novo: componente `FileUploader`, pronto para PDF e MP4, e `useUploadQueue` com `UploadList` para outros envios. Dois arquivos por vez, e a falha de um não para os outros ([`docs/operators/direct-upload.md`](docs/operators/direct-upload.md#vários-arquivos)).
- Envio de PDF e MP4 direto do navegador para o Spaces, sem passar pelo servidor: conferência do tipo e do tamanho depois do envio, cota reservada antes, e `uploadFile` com progresso para usar nas telas. Para ligar, rode `npm run spaces:cors -- --confirm` e agende o `retention-purge` ([`docs/operators/direct-upload.md`](docs/operators/direct-upload.md)).
- Índices TTL e parciais, que o Prisma não declara no MongoDB: liste em `scripts/lib/extraIndexes.cjs`. `npm run db:ensure-indexes` cria os que faltam e já roda no fim do `prisma:push` e do deploy na VM. **Ao atualizar uma VM**, copie de novo o `app.sh` da imagem ([`docs/operators/prisma-indexes.md`](docs/operators/prisma-indexes.md)).
- Erros 403, 404, 409 e 429 aceitam código próprio e um `data` opcional, que chega à tela em `ApiClientError`. As respostas atuais não mudam ([`docs/guidelines/ERRORS_AND_VALIDATION.md`](docs/guidelines/ERRORS_AND_VALIDATION.md#código-próprio-e-data)).
- Fila de jobs com tarefas periódicas (um executor por vez, com várias instâncias), adiamento que não conta como falha e limite por tipo ([`docs/operators/jobs.md`](docs/operators/jobs.md#tarefas-periódicas)).
- E-mails com a marca do projeto, em HTML e texto simples, nos três idiomas; antes, quase todos saíam só em inglês. Nome, cores, logo e textos em `src/constants/` ([`docs/operators/email.md`](docs/operators/email.md#aparência-e-textos)).
- Captcha opcional (Cloudflare Turnstile) no cadastro, no login e na recuperação de senha: `TURNSTILE_SITE_KEY` e `TURNSTILE_SECRET_KEY`. Sem elas nada muda. Com ele ligado, quem chama essas rotas sem navegador deixa de conseguir ([`docs/operators/captcha.md`](docs/operators/captcha.md)).
- IA em partes: o texto aparece enquanto o modelo escreve, e a geração para quando a pessoa sai. Rota de exemplo `POST /api/v1/ai/summaries` ([`docs/operators/ai.md`](docs/operators/ai.md#resposta-em-partes)).
- Cota de IA por pessoa: `AI_USER_DAILY_TOKENS`, padrão de 100 mil tokens em 24 horas. **Ao atualizar**, confira se o valor cabe no uso do seu projeto: ela vale para toda chamada feita em nome de alguém. Fornecedor próprio de IA passa a implementar também `streamText`.
- IA com Anthropic, OpenAI ou as duas: `AI_PROVIDER=anthropic,openai` usa a segunda quando a primeira cai. Modelo configurável por função, e fornecedor, modelo, tokens e tempo de cada chamada no log. `AI_PROVIDER=openai` continua valendo ([`docs/operators/ai.md`](docs/operators/ai.md)).
- Deploy numa VM sem repositório, Node nem build: a release publica a imagem no GHCR, e `./app.sh` prepara, atualiza, volta de versão, faz backup e restaura ([`docs/operators/vm.md`](docs/operators/vm.md)).
- `npm run demo`: o app completo com dados de exemplo, sem `.env`, Docker nem contas externas, com caixa de e-mails local. `npm run demo:screenshots` tira prints das telas em desktop e celular, claro e escuro ([`docs/operators/demo.md`](docs/operators/demo.md)).
- `npm run db:backup` e `npm run db:restore`: cópia do banco num arquivo e restauração, que só grava com o nome do banco em `--confirm` ([`docs/operators/backup.md`](docs/operators/backup.md)).
- Armazenamento de imagens local, opcional: `docker compose --profile storage up -d` e `SPACES_ENDPOINT` com `http://`, recusado com `ENVIRONMENT=prod`.

### Alterado

- Nenhum workflow roda mais nas PRs: `ci.yml`, `e2e.yml` e `image.yml` saíram, e lint, testes, build, E2E e imagem rodam na sua máquina antes do merge ([`docs/operators/pr-checks.md`](docs/operators/pr-checks.md)). **Ao atualizar** um projeto que quer manter o CI, não apague esses três arquivos.
- O merge na `main` não publica mais imagem: é preciso fazer uma release. **Ao atualizar** um projeto derivado, apague `publish.yml`.
- A exportação de dados não traz mais o IP de quem agiu sobre a conta, só o da própria pessoa.
- Entrar com o Google numa conta com senha vincula os dois sem pedir a senha, quando a conta e o Google já confirmaram o mesmo e-mail. Conta não confirmada, com 2FA ou com troca de e-mail em andamento continua pedindo. O vínculo gera um evento na auditoria e um e-mail de aviso, se a conta tem o e-mail confirmado ([ADR-010](docs/adr/010-google-oauth.md)).
- No celular, a navegação passa para uma barra de abas no fim da tela, no lugar do cabeçalho com o botão de menu, e os modais abrem como folha inferior, que sobe com o teclado. No computador nada muda. **Ao atualizar**, se o seu projeto tem mais de dois destinos `main` em `src/constants/navigation.ts`, escolha quais vão para a barra: ela comporta 5 itens, e Notificações, Perfil e Menu já ocupam 3.
- O app instalado ocupa a tela inteira do celular. Elemento seu preso à borda precisa desviar com `env(safe-area-inset-*)` ([`CONTEXT-DS.md`](CONTEXT-DS.md#celular)).
- Jobs de tipos diferentes rodam ao mesmo tempo, um de cada tipo por instância; antes, era um por vez no total.
- Conta criada pelo Google começa no idioma da tela do cadastro; antes, começava sempre em português.
- Quem não tem foto aparece com as iniciais do nome, numa cor que não muda, no menu e no perfil. O mesmo vale quando a foto não carrega.
- `ComplexButton`: `imageSrc` deu lugar a `media`, que recebe um componente, como o `Avatar`.
- No máximo 2 envios de imagem ao mesmo tempo por pessoa e 4 no servidor; o excedente recebe 429 com `Retry-After`. Envio parado por 60 s é cancelado.
- Avisos (toast) com visual novo: o de sucesso fecha sozinho em 6 s, com barra de progresso que pausa com o ponteiro ou o foco em cima; o de erro fica até ser fechado.
- A CSP completa passa a **bloquear**, antes só relatava. Se o seu projeto carrega script, fonte, imagem ou API de outro domínio, acrescente a origem em `src/config/securityHeaders.ts` antes de atualizar.
- O HSTS não vale mais para os subdomínios por padrão. Para manter como era, defina `HSTS_INCLUDE_SUBDOMAINS=true`; só faça isso se todos os subdomínios têm HTTPS. O cabeçalho agora sai só nas páginas, não na API nem nos arquivos estáticos; uma visita a qualquer página basta para o navegador guardá-lo.
- O IP do visitante, usado no limite de tentativas e na auditoria, vem do último endereço do `X-Forwarded-For`; os cabeçalhos da Cloudflare e da DigitalOcean só valem com `TRUSTED_PROXY`, e `X-Real-IP` deixa de valer. **Antes de atualizar**, confira o proxy ([`docs/operators/reverse-proxy.md`](docs/operators/reverse-proxy.md)). Se ele só envia `X-Real-IP`, passe a sobrescrever o `X-Forwarded-For`: sem isso o visitante forja o IP e escapa do limite. Se há Cloudflare ou DigitalOcean na frente, defina `TRUSTED_PROXY`: sem isso visitantes diferentes dividem o mesmo limite.
- O Compose não fixa mais o nome do container, a porta do Mongo nem a imagem `app:latest` (agora `<projeto>:latest`): `COMPOSE_PROJECT_NAME`, `MONGO_PORT` e `MONGO_DATABASE` no `.env`, preenchidos pelo `init-project`, que também escolhe a porta do app. Dois projetos sobem na mesma máquina. Sem as variáveis novas, volume, banco e porta continuam os mesmos; antes de defini-las, leia [`docs/mongo-auth-setup.md`](docs/mongo-auth-setup.md#quem-já-usava-os-nomes-antigos).
- `APP_BASE_URL` passa a ser obrigatória em builds de produção, só com a origem e em https (http só para `localhost`, com `ENVIRONMENT` diferente de `prod`). Sem ela o app não inicia: **confira o seu `.env`**.
- Next.js 16, React 19.3 e Node 24. O build de produção usa Turbopack.
- Dependências atualizadas, com sharp 0.35, OpenAI 7 e tailwind-merge 3 (a linha do Tailwind 4), e correções de segurança em pacotes indiretos. **Ao atualizar** um projeto que usa o tipo `sharp.Sharp`, importe `{ type Sharp }`. Runner próprio do GitHub Actions precisa da versão 2.327.1 ou mais nova.
- Validação com o zod 4, que corrige uma falha de consumo de memória. O texto dos erros 400 muda: campo ausente responde `Invalid input: expected string, received undefined`, antes `Required`. **Ao atualizar** um projeto com esquemas próprios, siga o [guia de migração do zod](https://zod.dev/v4/changelog): `z.record` pede dois argumentos, e a conferência de UUID, inclusive em `z.string().uuid()`, passa a recusar os que estão fora da RFC (`z.guid()` aceita como antes).
- O Dependabot deixa de abrir PR de versão maior dos pacotes npm: `npm outdated` lista as que existem ([`docs/operators/pr-checks.md`](docs/operators/pr-checks.md#atualização-de-dependências)).

### Corrigido

- Atrás do nginx, um envio podia receber erro 502 de vez em quando, porque o app fechava conexões que o nginx ainda ia usar.
- Na VM, `rollback`, migração confirmada e `restore` falhavam se a senha sorteada do MongoDB começasse com hífen.
- Uma release cancelada no meio do ensaio não impede mais a seguinte no mesmo runner.
- Perfil: com a API fora do ar, abrir as sessões ou o uso de espaço repetia a busca e o aviso de erro sem parar. Agora tenta uma vez por abertura e mostra o erro na seção.
- O log de produção mostra o nome do use case (`Running use case LoginUser`), e não mais uma letra que o build inventava.
- Outra conta Google com o mesmo e-mail não abre mais uma conta já vinculada: o app guarda o identificador da conta Google e pede a senha quando ele muda. Os vínculos atuais continuam valendo.
- A tela que vincula o Google com a senha pede também o segundo fator, se a conta tem 2FA; antes, bastava a senha.
- Conta criada pelo Google, sem senha, cria uma em "Esqueci a senha" mesmo sem o e-mail confirmado: o link do e-mail o confirma.
- Fechar um modal pelo teclado devolve o foco ao botão que o abriu; antes, o foco voltava para o começo da página. O recorte de foto passa a receber e a prender o foco.
- Se só a foto do perfil falhar, a mensagem diz isso, em vez de "Nickname inválido". Armazenamento que não responde é abandonado em 15 s por tentativa, em vez de prender o envio para sempre.
- No celular: o fim da tela não some mais atrás da barra do navegador, tocar num campo não dá zoom no iPhone, e botões e campos têm área de toque de 44 px. Notificações e admin não passam mais da borda da tela.
- As datas saem no fuso do app (`APP_TIME_ZONE` em `src/constants/app.ts`, padrão `America/Sao_Paulo`), iguais no servidor e no navegador; com o servidor em UTC apareciam 3 h adiantadas. `init-project` aceita `--time-zone`.
- Select e menu abrem por cima do modal, e no celular a página não trava mais depois de escolher um item do menu da conta. Se o seu projeto tem `z-index` próprio acima de 40, use a escala nova ([`CONTEXT-DS.md`](CONTEXT-DS.md#camadas-z-index)).
- Falha de rede ou do servidor não mostra mais a pessoa como deslogada: só 401 e 403 encerram a sessão na tela, e a consulta se repete até o servidor responder. Ao voltar para a aba, a sessão é conferida de novo.
- Trocar ou redefinir a senha invalida também o login com 2FA que já tinha passado da senha antiga.
- `/api/health` e `/api/health/database` voltam a responder a quem chama da própria máquina; davam 404 sem o token.
- Se não for possível sair da conta, a tela avisa.
- Toda rota que grava recusa pedido de outro site (403), inclusive trocar senha, editar perfil, excluir conta e encerrar sessões. Quem chama a API sem navegador precisa enviar `Origin` igual a `APP_BASE_URL`.
- Trocar a senha não derruba mais a sessão que acabou de ser aberta, e entrar logo depois de redefinir a senha funciona.
- O botão "Execute" do Swagger chama o próprio servidor, não `localhost:3000`.
- A busca de usuários do admin trata o texto como texto: `.*` não lista mais todas as contas.
- O perfil não diz mais que o seu próprio apelido está disponível.
- Requisições simultâneas sobre os mesmos dados não respondem mais 500: a gravação é repetida e, se o conflito persistir, a resposta é 409 `CONCURRENT_WRITE`.
- Sair da conta encerra a sessão mesmo com outras pessoas saindo ao mesmo tempo; se a gravação falhar, a resposta é erro, não 204.
- Se o e-mail com um código novo não puder ser enviado, o código anterior continua valendo.
- E-mails saem só depois de os dados serem gravados. Antes, um envio lento podia desfazer o cadastro, o login ou a troca de e-mail.
- Deploy e reinício não interrompem mais o job em andamento nem as respostas abertas: o app espera até 25 s (`SHUTDOWN_TIMEOUT_SECONDS`). **Confira o prazo de quem reinicia o app**: Docker sem o compose e PM2 matam o processo antes ([`docs/operators/graceful-shutdown.md`](docs/operators/graceful-shutdown.md)).
- Job que dura mais que a trava não roda duas vezes, e job de processo morto volta à fila em 60 s, antes 5 min.
- A foto da conta Google volta a ser importada no cadastro: o download falhava em toda conexão no Node 20 ou mais novo. Se a foto demorar ou falhar, o cadastro continua valendo.
- Um IP forjado em cabeçalho não escapa mais do limite de tentativas de login. No IPv6 o limite conta por rede /64.
- O Mongo do compose fica saudável também quando a senha gerada começa com hífen.
- Atrás de um proxy, o login não responde mais `Invalid origin` e o retorno do Google não leva mais a `0.0.0.0:3000`.
- A imagem Docker de produção volta a iniciar.
- O limite de conexões na `DATABASE_URL` passa a ser `maxPoolSize`. O Prisma recusa `connection_limit` com MongoDB: **troque no seu `.env`**.
- A tela de erro do app volta a cobrir a tela de erro padrão do Next.
- O botão de confirmação em dois passos mantém a confirmação quando recebe um clique de fora.

## [0.1.0] - 2026-10-26

Primeira versão: autenticação, perfil, administração, notificações, PWA, armazenamento de imagens, IA opcional e design system.
