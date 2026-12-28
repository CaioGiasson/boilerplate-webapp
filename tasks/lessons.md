# Lições aprendidas — App

Entradas curtas pós-incidente ou bug não óbvio. Formato: **sintoma → causa → prevenção**.

Atualize este arquivo após correções que um agente poderia repetir. Processo: [`AGENTS.md`](../AGENTS.md#memória-de-lições-taskslessonsmd).

---

## TX em todo use case (master port)

**Sintoma:** Latência alta em listagens (`ListUserImages`, GET perfil); contenção no Mongo sem writes.

**Causa:** `UseCaseMasterPort.run()` abre transação por padrão, e o use case de leitura não desligava isso.

**Prevenção:** use case só de leitura, ou que chama serviço externo, sobrescreve `transactional` com `false`; com mais de uma escrita, mantém a transação ou usa as fases do ADR-007. `tests/conventions/useCaseTransactions.test.ts` confere a leitura pura e o caso de mais de uma escrita; a chamada externa depende da review. Repositories de mutação usam `injectables.prisma`; não chamar `getPrismaClient()` no meio de uma TX.

---

## Root Prisma client fora da transação

**Sintoma:** Dados inconsistentes ou writes invisíveis dentro do mesmo use case; difícil de reproduzir.

**Causa:** Código chama `DbCommander.getClient()` ou `new PrismaClient()` enquanto o use case já está em `$transaction` — writes vão para conexão diferente.

**Prevenção:** Repositories recebem apenas `Prisma.TransactionClient` do master port. Services não acessam Prisma. Ver [`docs/architecture.md`](../docs/architecture.md).

---

## Keys legadas no Spaces (`dev/images/…`)

**Sintoma:** Objetos públicos com prefixo `dev|prod|test`; URLs previsíveis; ACL inconsistente.

**Causa:** Formato antigo `{env}/{category}/{hash}` antes do padrão `{ownerId}/{category}/{hash}`.

**Prevenção:** Uploads novos via `Storage.service` com key `{ownerId}/…`. Migração: `npm run spaces:migrate-keys -- --dry-run` antes de `--confirm`. Doc: [`docs/operators/spaces-key-migration.md`](../docs/operators/spaces-key-migration.md).

---

## i18n — string só em um catálogo

**Sintoma:** Build ou runtime falha; UI em branco para locale `es`; TypeScript reclama de chave faltando.

**Causa:** Chave adicionada em `pt.ts` mas não em `en.ts` / `es.ts` ou em `types.ts`.

**Prevenção:** Sempre editar os três catálogos + tipos. Checklist em [`AGENTS.md`](../AGENTS.md#i18n--checklist).

---

## Scripts de operador em produção

**Sintoma:** Vazamento de e-mails mascarados, mutação acidental de bucket, ou crash por env de prod.

**Causa:** Rodar `list-users`, backfills ou migrações Spaces no host de produção.

**Prevenção:** Scripts usam `refuseIfProduction()` quando aplicável. Preferir `--dry-run`. Nunca operar no mesmo host que `next start` sem flag explícita do mantenedor.

---

## Cookie de sessão em dev vs prod

**Sintoma:** Login OK mas sessão não persiste em HTTPS; ou cookie rejeitado em localhost.

**Causa:** Em produção o cookie usa prefixo `__Host-` e exige `Secure`. Em dev usa nome simples `app-session`.

**Prevenção:** Testar auth com o mesmo `NODE_ENV`/proxy do ambiente alvo. Ver `src/utils/session.ts` e ADR-001.

---

## Documentação só no board do GitHub

**Sintoma:** Feature “fechada” na issue, mas ninguém encontra contrato HTTP, ADR ou runbook no repo; agentes reimplementam ou quebram API.

**Causa:** Aceite cumprido só no código + comentário na issue, sem atualizar `docs/`, `requests/`, ADR ou README quando o escopo exige.

**Prevenção:** Toda feature mergeada deve deixar rastro no repositório conforme o aceite (ex.: rota nova → `requests/` + checklist DTO; decisão → ADR; operação → `docs/operators/`). O board rastreia _trabalho_; o repo é a _fonte de verdade_ do produto.

---

## Soft delete — `deletedAt` ausente no documento

**Sintoma:** Registros “deletados” ou duplicados aparecem em listagens; contagem errada após soft delete antigo.

**Causa:** Filtro `deletedAt: null` só — no MongoDB o campo pode **não existir** em documentos criados antes do soft delete ou migrados.

**Prevenção:** Em queries de entidades com soft delete, usar condição equivalente a “não deletado”, por exemplo `OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }]` ou helper compartilhado no repository. Nunca assumir que `deletedAt` está sempre presente.

---

## Google OAuth — match só via `pendingEmail`

**Sintoma:** Conta alheia recebe sessão Google sem senha durante troca de e-mail.

**Causa:** Lookup por `pendingEmail` + `googleLinkedAt` (vínculo do e-mail _atual_) levava a `session` sem prova de posse do endereço pendente.

**Prevenção:** Em `decideGoogleOAuthCallback`, se `matchedBy === 'pendingEmail'`, sempre `pending_link` (senha). Nunca tratar `googleLinkedAt` como identidade do e-mail pendente.

---

## Prisma 6 no bundle Edge (`instrumentation.ts`)

**Sintoma:** `next build` falha com `Module not found: Can't resolve './query_engine_bg.wasm?module'` apontando para `node_modules/.prisma/client/wasm-edge-light-loader.mjs`.

**Causa:** `src/instrumentation.ts` importava `Db.manager` (Prisma) de forma estática; o Next compila o arquivo também para o runtime Edge e o Prisma 6 resolve a build `wasm` nesse bundle. Um `return` antecipado em `register()` não elimina o import.

**Prevenção:** `instrumentation.ts` só faz `import()` dinâmico de `instrumentation-node.ts` **dentro** de `if (process.env.NEXT_RUNTIME === 'nodejs')`. Código com Prisma, `process.on` e `validateEnv` mora em `instrumentation-node.ts`.

---

## Hostname com 4 rótulos tratado como IPv4 inválido

**Sintoma:** URL de imagem legítima como `https://static.cdn.example.com/a.png` recusada com "Invalid image URL" em `parsePublicHttpUrl`.

**Causa:** `isBlockedIp` recebia o hostname e `isBlockedIpv4` devolvia `true` para qualquer string com 4 rótulos separados por ponto cujo rótulo não fosse número.

**Prevenção:** `isBlockedIp` só bloqueia IP literal (via `ipaddr.js`, `range() !== 'unicast'`) ou literal malformado que _parece_ IPv4 (só dígitos/hex e pontos). Nome de host passa para `isBlockedHostname` e para a checagem do DNS em `RemoteFetch.assertPublicHost`. Teste de regressão em `tests/utils/safeImageUrl.test.ts`.

---

## `/error.html` em iframe bloqueado por `X-Frame-Options: DENY`

**Sintoma:** o `error-guard.js` cria um iframe apontando para `/error.html`, mas o quadro fica em branco/recusado e o usuário continua vendo a tela padrão de erro do Next.

**Causa:** `buildSecurityHeaders` aplica `X-Frame-Options: DENY` e `frame-ancestors 'none'` em todas as rotas, inclusive ao próprio `/error.html`.

**Prevenção:** `next.config.ts` serve `/error.html` com `buildSameOriginFrameableHeaders` (`SAMEORIGIN` / `frame-ancestors 'self'`), declarado **depois** de `/:path*` (a última regra vence). Coberto por `tests/config/securityHeaders.test.ts`; conferir com `curl -I /error.html` após mudar headers.

---

## Campo obrigatório novo em `User` quebra contas antigas no MongoDB

**Sintoma:** depois de adicionar um campo não opcional ao model `User`, a leitura de contas criadas antes dele falha (Prisma não encontra o valor obrigatório no documento).

**Causa:** o MongoDB não tem migração de schema; documentos antigos simplesmente não têm o campo.

**Prevenção:** campo novo em `User` entra como **opcional** (`role UserRole?`), o código normaliza ausência (`normalizeUserRole`) e um script `--dry-run`/`--confirm` faz o backfill (`npm run user-role:backfill`).

---

## SVG aceito por engano no pipeline de imagem (sharp)

**Sintoma:** upload com `Content-Type: image/png` e conteúdo SVG é processado em vez de recusado.

**Causa:** o mime vem do cliente e o `sharp` rasteriza SVG (via librsvg) mesmo quando o nome/mime diz outra coisa.

**Prevenção:** `SharpImageProcessor` lê `metadata().format` e só aceita `jpeg`, `png`, `webp` e `gif`; também limita `limitInputPixels`. Teste de regressão em `tests/services/imageProcessor.test.ts`.

---

## Service worker cacheando HTML autenticado

**Sintoma (risco):** em computador compartilhado, páginas de um usuário continuam abrindo offline depois do logout.

**Causa:** estratégia network-first que grava documentos HTML no cache do service worker; o logout não limpa esse cache.

**Prevenção:** `public/sw.js` **não** guarda HTML nem `/api` (ADR-014); só assets públicos e imutáveis. Teste em `tests/lib/pwa/serviceWorker.test.ts` garante que a navegação não entra em cache. Se um dia precisar cachear páginas, defina política por rota e limpe os caches no logout primeiro.

---

## `next dev` reescreve o `AGENTS.md` e o `tsconfig.json` (Next 16)

**Sintoma:** depois de rodar `npm run dev`, o `AGENTS.md` aparece alterado com blocos `nextjs-agent-rules` e `nextjs-agent-upgrade`; o build reformatava o `tsconfig.json` inteiro.

**Causa:** o Next 16 grava as próprias instruções no `AGENTS.md` e completa o `tsconfig.json` quando faltam opções que ele exige (`jsx: react-jsx`, `.next/dev/types`).

**Prevenção:** `next.config.ts` desliga `agentRules` e `experimental.agentUpgrade`, e o `tsconfig.json` já traz as opções exigidas. Depois de atualizar o Next, rode `dev` e `build` e confira o `git status`.

---

## `next build` do Next 16 verifica os tipos dos testes

**Sintoma:** `Failed to type check` com erros só em `tests/`, embora `npm run typecheck` passasse (na época ele não lia os testes).

**Causa:** o Next 15 descartava erros de tipo em `*.test.*` e `*.spec.*`; o Next 16.5 roda o `tsc` com o `tsconfig.json` inteiro, sem esse filtro. O Jest só transpila (`isolatedModules`), então os erros antigos nunca apareceram.

**Prevenção:** o `tsconfig.json` da raiz, lido pelo `next build`, exclui `tests/`. O `npm run typecheck` usa o `tsconfig.typecheck.json`, que inclui os testes, e roda antes de todo merge.

---

## Atualização do Next muda textos e ferramentas sem quebrar o build

**Sintoma:** `public/error-guard.js` deixou de reconhecer a tela de erro padrão, e `npm run analyze` terminava com sucesso sem gerar relatório.

**Causa:** o Next 16 trocou o texto da tela padrão e passou a construir com Turbopack, que o `@next/bundle-analyzer` não suporta.

**Prevenção:** o teste do guard lê o `global-error.js` do Next instalado, em vez de comparar a constante com ela mesma. Ao atualizar o Next, rode também os scripts fora das verificações da PR (`analyze`).

---

## Imagem Docker que constrói e não inicia

**Sintoma:** `docker build` terminava bem, mas o container caía ao iniciar; corrigido isso, toda consulta ao banco falhava.

**Causa:** o `next.config.ts` é carregado também em produção e importava um pacote de `devDependencies`. Depois, a `DATABASE_URL` do compose usava `connection_limit`, opção dos conectores SQL do Prisma, que o MongoDB recusa.

**Prevenção:** `tests/conventions/productionRuntime.test.ts` recusa os dois casos, e `npm run smoke:image` confere a imagem com o Mongo no ar. `/api/ping` não toca no banco: healthcheck verde não prova que o app funciona.

---

## Origem da request não é a origem pública

**Sintoma:** atrás de um proxy, o login respondia 403 `Invalid origin` e o retorno do Google levava a `0.0.0.0:3000`. Em desenvolvimento tudo funcionava.

**Causa:** `request.nextUrl.origin` é o endereço em que o Node escuta. O `x-forwarded-host` não serve de conserto: o cliente pode forjá-lo.

**Prevenção:** use `getPublicOrigin(request)`, que lê `APP_BASE_URL`. `tests/conventions/publicOrigin.test.ts` recusa outra leitura da origem em `src/`, e o workflow `Image` tenta o login pela imagem com cabeçalhos de proxy.

---

## Erro engolido dentro da transação esconde o conflito de escrita

**Sintoma:** com logins simultâneos na mesma conta, um deles respondia 500.

**Causa:** a gravação do último aparelho ficava num `try/catch` de "melhor esforço" dentro da transação. No conflito, o Mongo cancela a transação inteira; engolir o erro só adia a falha para o próximo comando, já sem o código que permite tentar de novo.

**Prevenção:** dentro de `runInTransaction`, deixe o erro de escrita subir. O que é opcional vai em `injectables.afterCommit`, com o próprio `try/catch`. `tests/conventions/effectsAfterCommit.test.ts` recusa `catch` que ignora o erro em `src/repositories/`.

---

## `fetch` falso no teste esconde defeito de conexão

**Sintoma:** todo download por URL falhava com `ERR_INVALID_IP_ADDRESS`, e os testes do serviço passavam.

**Causa:** do Node 20 em diante, o socket pede ao `lookup` a lista de endereços (`all: true`), e o nosso devolvia um só. Os testes injetavam um `fetch` falso, que não chega a abrir conexão.

**Prevenção:** código que mexe em `lookup`, `Agent` ou socket é testado contra um servidor HTTP local, como em `tests/services/RemoteFetch.service.test.ts`. Injete a resolução de nomes, não o `fetch`.

---

## Heredoc do shell apaga a contrabarra em `'\\'` ao anexar JS a um arquivo

**Sintoma:** `public/sw.js` quebrou com `SyntaxError: missing ) after argument list`; o lint apontou `Parsing error` numa linha com `link.includes('\')`.

**Causa:** o literal `'\\'` (uma contrabarra) escrito via `cat >> arquivo <<'EOF'` chegou ao arquivo como `'\'`, que escapa a aspa e abre string.

**Prevenção:** edite arquivos JS/TS com a ferramenta de edição, não com heredoc de shell; depois de qualquer geração de código, rode `node --check` (para `.js` puro) e o lint.

---

## `{...props}` depois do handler desliga o clique do componente

**Sintoma:** o botão de confirmação em dois passos deixa de confirmar, ou age no primeiro clique, quando recebe `onClick` de quem o usa (por exemplo, dentro de um gatilho com `asChild`).

**Causa:** em JSX a última prop vence. Com `{...rest}` depois de `onClick`, o handler recebido substitui o do componente em silêncio.

**Prevenção:** nos componentes compartilhados, o spread vem antes dos handlers; se o de quem usa também precisa rodar, desestruture a prop e chame os dois (como `onChange` em `TextInput`). `tests/conventions/spreadAfterHandler.test.ts` acusa o caso.

---

## Script de shell com CRLF não roda no Linux

**Sintoma:** `/usr/bin/env: 'bash\r': No such file or directory` no servidor ou no contêiner, com o arquivo editado no Windows. Chamado com `bash script.sh`, o erro aparece na primeira opção, como em `set: pipefail\r: invalid option name`.

**Causa:** o Git do Windows converteu o fim de linha para CRLF e o `\r` entrou no shebang.

**Prevenção:** `.gitattributes` fixa LF no checkout (CRLF só em `.bat` e `.cmd`). `tests/conventions/lineEndings.test.ts` confere os arquivos versionados, a regra e os `.sh` no disco. Arquivo já em CRLF no disco: apague-o e recupere com `git checkout -- <arquivo>`.

---

## Regra que nenhum teste confere é esquecida

**Sintoma:** convenções combinadas, como a ordem alfabética dos scripts do `package.json`, voltam a ser quebradas em PRs seguintes.

**Causa:** nada acusa a quebra: depende de alguém lembrar na review.

**Prevenção:** lição ou convenção que dá para conferir por código vira teste na mesma PR: regra do repositório em `tests/conventions/`, comportamento junto do módulo. Na documentação fica o motivo.

---

## 502 raro em POST, só atrás do nginx

**Sintoma:** de vez em quando um envio recebe 502, sem erro no log do app. Os GET nunca falham.

**Causa:** com `keepalive` no upstream, o nginx reaproveita uma conexão que o Node acabou de fechar (5 s ociosa). Ele repete um GET em outra conexão, mas não um POST.

**Prevenção:** `--keepAliveTimeout 75000` no `next start`, acima dos 60 s do nginx. Conferem isso `tests/conventions/productionRuntime.test.ts` e o `smoke:vm`.
