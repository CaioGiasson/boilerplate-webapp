# Design system — Boilerplate Webapp

Componentes, props e detalhes visuais para agentes de IA. **Leia antes de criar ou alterar tela, componente ou token visual.** Produto: [`CONTEXT.md`](CONTEXT.md). Regras do repositório: [`.cursor/rules/design-system.mdc`](.cursor/rules/design-system.mdc).

Snapshot: **2026-12-25**.

## Onde está

- Componentes: `src/design-system/*.tsx`, exportados por `src/design-system/index.ts` (importe de `@/design-system`).
- Primitivos Radix (shadcn): `src/components/ui/` (`avatar`, `button`, `dropdown-menu`, `label`, `select`, `sheet`, `slider`, `switch`, `tooltip`). Não importe `ui/` em tela quando existir wrapper no design system.
- **Catálogo vivo:** rota `/ds-components` (`src/components/ds-catalog/catalog.ts` = fonte única; exemplos em `DsComponentExample.tsx`). Componente novo entra nos **três**: arquivo, `index.ts` e catálogo (com exemplo).
- Tokens: variáveis CSS em `src/app/globals.css` (`--background`, `--foreground`, `--surface`, `--border`, `--muted`, `--destructive`…), mapeadas para o Tailwind 4. Tema escuro por classe `dark` no `<html>`, aplicada por `public/theme.js` antes da hidratação (cookie `app-theme`).

## Regras para componentes

1. **Sem texto fixo:** rótulos vêm por props ou `useTranslations`; catálogos em `src/constants/texts/{pt,en,es,types}.ts`.
2. **`{...props}` antes dos handlers internos** (`onKeyDown`, `onChange`…) ou componha os handlers: espalhar depois faz o handler do consumidor apagar o do componente.
3. Importe os irmãos pelo arquivo (`@/design-system/Button`), não por `@/design-system`, dentro do próprio design system e em componentes que serão testados em jsdom (o índice puxa `next-intl/navigation`, que o Jest não transforma).
4. Sem referência de domínio (nomes de produto, entidades).
5. Teste em `tests/design-system/` (jsdom + `renderInJsdom`).

## Componentes (por categoria do catálogo)

| Categoria  | Componentes                                                                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| actions    | `Button`, `ConfirmActionButton` (confirmação em dois cliques), `ComplexButton` (ícone + título + subtítulo), `IconButton`                                                                                               |
| inputs     | `TextInput`, `TextArea`, `InputPassword`, `InputTitle`, `InputTextArea`, `CodeInput`, `SearchBar`, `TagsInput`, `FileInput`, `FileDropzone`, `AppSelect`, `AppMultiSelect`, `AppSlider`, `Toggle`, `ColorPalettePicker` |
| navigation | `NavIconButton`, `NavIconLink` (com tooltip), `AppDropdownMenu`, `TabBar`/`TabBarItem`, `Tabs`, `Pagination`                                                                                                            |
| feedback   | `Toast`/`ToastProvider`/`useToast`, `HelperBar` (faixa contextual com dispensar), `StorageProgressBar`, `UploadList`, `ImageCropModal`, `Tooltip`, `PasswordChecklist`, `Modal`, `Badge`, `Skeleton`, `EmptyState`      |
| layout     | `Title`, `SettingsSection`, `AccordionGroup`/`AccordionSection`, `Avatar`, `DataTable`                                                                                                                                  |
| icons      | `Icon` (Lucide com tamanho padrão), `MultiIcon` (composição de ícones), `GoogleIcon`                                                                                                                                    |

### Detalhes que costumam importar

- **`StorageProgressBar`** (`percentUsed`): verde < 60 %, âmbar ≥ 60 %, vermelha > 90 % (`storageProgressTone` em `constants/storageQuota.ts`). Calcule o percentual com `storagePercentUsed(bytes, quota)`.
- **`UploadList`** (`items`, rótulos, `onRemove`, `onRetry`): um envio por linha, com barra de progresso. Não envia: recebe os itens de `useUploadQueue`. Pronto para telas, com escolha de arquivo e textos: `FileUploader` (`src/components/files/`).
- **`Avatar`**: `src`, `names` (até 2 iniciais do primeiro nome da lista que tiver letra, sem foto ou quando ela falha), `colorSeed` (o `id` da pessoa, para a cor não mudar com o nome), `fallback` (sem iniciais). O texto acompanha o tamanho dado em `className`. Todo ponto que mostra uma pessoa usa este componente. Cores e iniciais em `src/utils/initials.ts`.
- **`ImageCropModal`**: `open`, `imageSrc`, `aspect`, `title`, `confirmLabel`, `cancelLabel`, `zoomLabel`, `onCancel`, `onConfirm(areaEmPixels)`. Fecha com Escape. O recorte em si é `lib/image/cropToWebp.ts` (`cropToWebpBlob`, lado de saída ≤ 512 px).
- **`HelperBar`** (`children`, `dismissLabel`, `onDismiss`, `testId`): altura fixa `HELPER_BAR_BLOCK_REM`.
- **`AppMultiSelect`** (`options`, `values`, `onValuesChange`, `label`, `placeholder`): resume as escolhidas separadas por vírgula.
- **`Toast`**: `useToast().toast({ variant: 'success' | 'error', title, description? })`; sucesso fecha em 6 s, com barra de progresso que pausa com o ponteiro ou o foco em cima; erro fica até ser fechado. Fecha ao clicar e some ao trocar de rota. Aparece por cima de modais. Sem movimento quando o sistema pede menos animação, mas o tempo continua valendo.
- **`Modal`** (`open`, `onOpenChange`, `title`, `description?`, `closeLabel`, `footer?`, `size`: `sm`|`md`|`lg`): Radix Dialog; foco preso, Escape e clique fora fecham. Controlado. Sem `description`, o `aria-describedby` é omitido. A moldura (`DialogFrame`, uso interno) é a mesma do `ImageCropModal`: no centro da tela e, abaixo de 640 px, em folha inferior.
- **`DataTable<T>`** (`caption`, `columns`, `rows`, `getRowId`, `loading?`, `skeletonRows?`, `emptyState?`, `sort?`, `onSortChange?`): `caption` é só para leitor de tela. Coluna `sortable` vira botão com `aria-sort`; o clique pede `asc`→`desc` por `onSortChange`, **a tabela não reordena** (quem tem os dados, ou a API, ordena). `loading` troca as linhas por `Skeleton`; `emptyState` (use `EmptyState`) só aparece sem linhas e sem `loading`. Rola na horizontal em tela estreita.
- **`Pagination`** (`navLabel`, `previousLabel`, `nextLabel`, `hasPrevious`, `hasNext`, `onPrevious`, `onNext`, `summary?`, `disabled?`): anterior/próxima, sem total de páginas — feito para paginação por cursor.
- **`TabBar`** (`label`) e **`TabBarItem`** (`active?`, `asChild?`): navegação do celular, até 5 itens. Com `asChild` o filho é um `Link`; sem ele, um botão, para o que abre algo. Fica depois do conteúdo, nunca por cima. Não confundir com `Tabs`, que troca painéis na mesma página.
- **`Tabs`** (`items`, `value`, `onValueChange`, `label`, `children`): controlado, ativação automática (← → Home End pulam abas `disabled`); um painel só, com o conteúdo da aba ativa.
- **`Badge`** (`variant`: `neutral`|`success`|`warning`|`danger`|`info`), **`Skeleton`** (tamanho por `className`, `aria-hidden`) e **`EmptyState`** (`title`, `description?`, `icon?`, `action?`).
- **`NavIconLink`/`NavIconButton`**: ícone sem fundo, tooltip sem atraso à direita (`side`).

## Camadas (`z-index`)

Escala única em `src/app/globals.css`: `z-overlay` (modal, menu lateral) < `z-menu` (select, dropdown) < `z-tooltip` < `z-toast` < `z-app-update` < `z-app-error`. O conteúdo da página usa até `z-40`. Entre dois da mesma camada vence o que abriu por último. Camada nova entra também em `src/lib/utils.ts`, para o `cn` resolver o conflito. Os pacotes `@radix-ui/*` compartilham uma só cópia de `react-dismissable-layer`: atualize todos juntos, senão a página fica sem responder ao toque depois de fechar um menu. `tests/conventions/layers.test.ts` confere os dois.

## Celular

- Altura da tela em `dvh`, nunca `vh` (`tests/conventions/viewportHeight.test.ts`).
- Com ponteiro de toque (`pointer-coarse:`), campo tem 16 px de fonte, senão o iPhone dá zoom ao focar, e 44 px de altura.
- Controle desenhado com menos de 44 px leva `touch-target relative`: a área de toque cresce e o desenho não muda. `Button`, `IconButton` e `NavIconLink` já têm. Controles empilhados bem juntos usam `pointer-coarse:min-h-11`, para as áreas não se sobreporem.
- `e2e/ui/mobile.spec.ts` mede campos e área de toque nas telas principais e no catálogo, e confere que nada passa da borda em 320 px; tela nova entra na lista dele.
- Teclado virtual: a página não muda de tamanho quando ele abre. O que fica preso ao fim da tela usa `useKeyboardInset`, como a moldura dos modais.
- O app ocupa a tela inteira (`viewport-fit=cover`). O que encosta na borda desvia do recorte da câmera e da barra do sistema com `env(safe-area-inset-*)`; `AppShell`, `TabBar`, modais, toast e menu lateral já desviam.

## Layout

`AppShell` (`src/components/layout/`): `Sidebar` à esquerda (64 px) no computador; abaixo de 768 px, `MobileTabBar` no fim da tela: destinos `main` de `navigation.ts`, notificações e perfil (ou Entrar) e o botão Menu, que abre a `Sidebar` em `Sheet`. Completam a moldura `PageTransition`, faixa de impersonamento no topo (altura publicada em `--app-banner-h`; o shell usa `h-[calc(100dvh-var(--app-banner-h,0px))]`), `PwaInstallBanner` e `CookieNotice` no rodapé do `main`. Itens de navegação em `src/constants/navigation.ts`; sino de notificações e atalho de admin são montados na `Sidebar` conforme sessão/papel; a contagem de não lidas é consultada uma vez, no `AppShell`.

## Hooks de UI

`useMediaQuery(query)` (`false` no servidor), `useKeyboardInset(enabled)` (px cobertos pelo teclado virtual), `useUnreadNotificationCount(enabled)` (polling de 60 s e ao voltar para a aba), `useUploadQueue(upload)` (fila de envios; sair da tela cancela), `useRequest(load)` (dados, carregando, falha e `reload` de uma lista), `useHydrated()` (`false` até a hidratação: para ler cookie ou `localStorage` no render). Não chamar `setState` direto num efeito (o lint recusa): derive no render, use a `key` ou um destes hooks.

## Como manter este arquivo

Componente, prop ou regra visual nova → atualize a tabela/seção e a data do snapshot, o catálogo `/ds-components` e o teste.
