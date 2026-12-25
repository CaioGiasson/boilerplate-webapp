# Buscadores e métricas

## Que páginas aparecem no Google

Toda página nasce **fora** dos buscadores (`noindex` no layout de `src/app/[locale]`). Só entram as de [`src/constants/publicPages.ts`](../../src/constants/publicPages.ts): home, login, cadastro, termos e privacidade.

Para abrir uma página nova:

1. Acrescente o caminho em `PUBLIC_PAGE_PATHS`.
2. Na página, exporte `generateMetadata` com `buildPublicPageMetadata({ locale, path, title, description })`, de [`src/lib/seo.ts`](../../src/lib/seo.ts). O título e o resumo ficam em `publicPages`, em `src/constants/texts/`, nos três idiomas.

Com isso ela ganha endereço canônico, `hreflang`, Open Graph e entra no `/sitemap.xml`. O teste `tests/conventions/publicPages.test.ts` falha se faltar um dos dois passos.

**Página com endereço dinâmico** (`/blog/[slug]`) não entra na lista. Use `buildPublicPageMetadata` com o caminho montado (``path: `/blog/${slug}` ``) e acrescente os endereços em [`src/app/sitemap.ts`](../../src/app/sitemap.ts), lidos do banco.

**Não** bloqueie página privada no `robots.txt`: o buscador deixaria de ler o `noindex`, e o endereço ainda poderia aparecer se alguém o linkasse.

A home leva dados estruturados (`Organization` e `WebSite`). Página com conteúdo próprio (artigo, produto, perguntas) ganha os seus com o componente `JsonLd`. A imagem do Open Graph é o ícone do app (`public/pwa-512.png`), que o projeto derivado troca.

## Depois de publicar

1. Cadastre o domínio no [Google Search Console](https://search.google.com/search-console) e no [Bing Webmaster Tools](https://www.bing.com/webmasters) e envie `https://seu-dominio/sitemap.xml`. A confirmação por DNS não pede mudança no código.
2. Num ambiente de testes aberto na internet, exija senha no proxy: ele tem as mesmas páginas públicas e pode aparecer na busca.

## IndexNow (opcional)

Avisa Bing, Yandex e outros assim que uma página muda. O Google não participa.

1. Defina `INDEXNOW_KEY` com 8 a 128 letras, números ou hífens (`openssl rand -hex 16`) e reinicie o app. A chave não é segredo: o app a publica em `https://seu-dominio/<chave>.txt`, para provar que o domínio é seu.
2. Confira e envie:

    ```bash
    npm run indexnow -- --dry-run
    npm run indexnow -- --confirm
    ```

    No Docker, `docker compose exec app npm run indexnow -- --confirm`.

O comando lê o sitemap no ar e envia todos os endereços. Rode quando o conteúdo das páginas públicas mudar, e não a cada deploy: envio repetido sem mudança pode ser recusado (429).

## Métricas sem cookies (opcional)

Conta visitas com o [Umami](https://umami.is), que não usa cookies. Sem as variáveis, nenhum script externo é carregado e a CSP não libera nada a mais.

1. Suba uma instância do Umami e cadastre o site nela.
2. Defina as duas variáveis e reinicie (não precisa de build novo). Com só uma o app não inicia.

    | Variável               | O que é                                          |
    | ---------------------- | ------------------------------------------------ |
    | `ANALYTICS_SCRIPT_URL` | endereço do script na sua instância, com `https` |
    | `ANALYTICS_WEBSITE_ID` | id do site no Umami                              |

3. **Antes de ligar em produção**, cite as métricas na política de privacidade (`content/legal/privacy.*.md`) e confira [suboperadores](subprocessors-ropa.md). Sem cookie não quer dizer sem dado pessoal: a instância recebe o IP e o navegador de quem visita.

O que o app garante:

- **Token de link não vai para as métricas.** O envio automático do Umami fica desligado, e o app manda só o caminho da página (`/pt/login`), sem parâmetros, e a origem do site de onde a pessoa veio. Por isso os relatórios de campanha (`utm_*`) ficam vazios.
- Quem ligou o "não rastrear" do navegador fica de fora.
- A CSP libera só a origem do script, para baixar e para enviar. Uma instância que envia para outro domínio, como a versão em nuvem do Umami, é bloqueada: acrescente a origem em `src/config/securityHeaders.ts`.

O script roda dentro do app, inclusive nas telas de quem está logado. Use só uma instância em que você confia.
