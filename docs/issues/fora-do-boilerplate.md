# Avaliado e deixado de fora

O que já foi avaliado e o boilerplate não tem. Serve para um projeto derivado que precise de um destes recursos.

## Uso offline com dados

- **Conexão por sonda, não pelos eventos do navegador:** `GET /api/ping` com tempo limite de 1 s. Duas falhas seguidas valem offline, e um sucesso volta. `navigator.onLine === false` vale offline na hora.
- **Leitura:** cópia das listas já carregadas em IndexedDB, um banco por conta, apagado no logout.
- **Escrita:** fila com um identificador criado ao enfileirar e nunca trocado, para o servidor recusar repetição. Rede, 5xx, 401, 408 e 429 mantêm o item na fila; outro 4xx marca falha e segue. Só uma aba envia por vez (`navigator.locks`). Ao sair da conta com itens na fila, avise antes de apagar. No servidor, `src/utils/idempotency.ts` já recusa repetição, mas guarda em memória: com várias instâncias, use o banco.
- **HTML de página autenticada nunca vai para o cache** ([ADR-014](../adr/014-pwa-service-worker.md)).

## Tempo real

- **Comece por SSE:** funciona com `next start`, numa rota comum. Resolve avisar a aba aberta de algo novo.
- **WebSocket** só com tráfego nos dois sentidos: exige servidor Node próprio no lugar do `next start`, `wss:` na CSP, `Upgrade` no proxy, e conferir a sessão e a origem na conexão.
- **Com mais de uma instância**, os dois precisam de um canal entre elas, como Redis ou change streams ([`scalability.md`](../known-issues/scalability.md)).
- Reconexão com variação no intervalo, e consulta HTTP só enquanto a conexão estiver fora.

## Canal de suporte no app

Pedido da pessoa (erro ou sugestão) com título e detalhes, lista dos próprios e resposta de um admin. Primeira versão sem anexo. Não é a denúncia de conteúdo, que já existe ([`moderation.md`](../operators/moderation.md)).

## Páginas de produto

Landing, sobre e novidades: seções configuráveis em `src/constants/` nos três idiomas, sem texto nem imagem de um produto específico. Página pública entra em `src/constants/publicPages.ts` ([`seo.md`](../operators/seo.md)).
