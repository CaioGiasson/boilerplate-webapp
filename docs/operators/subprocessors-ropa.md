# RoPA / suboperadores (PRIV-I07)

Registro interno das operações de tratamento (LGPD art. 37; GDPR art. 30) e cadeia de operadores (LGPD art. 39; GDPR art. 28). DPA Spaces: ver PRIV-C05 / `docs/operators/transfers.md`. Revisão jurídica permanece recomendada.

**Encarregado / contato de privacidade:** **Caio Felipe Giasson** — `cainitech@gmail.com` (PRIV-I08).

## Controlador

| Campo                   | Valor                                                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Controlador             | App (operado por Caio Felipe Giasson)                                                                            |
| Contato                 | Caio Felipe Giasson — `cainitech@gmail.com`                                                                      |
| Finalidades principais  | Conta; armazenamento e exibição de imagens; autenticação/segurança; denúncias e obrigações legais                |
| Bases (rascunho)        | Contrato; consentimento no cadastro; segurança / obrigação legal quando couber — ver política pública            |
| Categorias de titulares | Usuários cadastrados; eventualmente denunciantes                                                                 |
| Categorias de dados     | Conta (nome, nick, e-mail, foto); hash de senha; sessão; imagens e metadados; settings; logs técnicos; denúncias |

## Suboperadores / infraestrutura

| Ator                                                    | Papel                                                        | Localização                                                                        | Dados / atividade                                                                                                                                                                                | Contrato / DPA                                                                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **DigitalOcean Spaces**                                 | Operador (object storage)                                    | Região **nyc3** (EUA)                                                              | Objetos de imagem/avatar; keys `{ownerId}/…`                                                                                                                                                     | [x] DPA via ToS DO ([ToS 2023](https://www.digitalocean.com/legal/terms-of-service-agreement-2023)) · SCC no DPA se titulares UE |
| **MongoDB**                                             | Infra própria **ou** operador cloud                          | **Local/TBD** (Compose com auth em dev; produção a definir — managed ou self-host) | Contas, imagens (metadados), SessionEvents, settings                                                                                                                                             | [ ] Self-host documentado **ou** DPA do provedor cloud                                                                           |
| **Hosting da app**                                      | Operador                                                     | **TBD** (Vercel / VPS / outro — preencher ao fechar deploy)                        | Runtime Next.js; logs de request; cookies de sessão no edge/host                                                                                                                                 | [ ] DPA / termos do host                                                                                                         |
| **E-mail transacional**                                 | Operador (futuro)                                            | TBD                                                                                | Verificação / avisos de conta (PRIV-I05 / SEC-I04)                                                                                                                                               | [ ] DPA quando houver provedor                                                                                                   |
| **next/font (Geist)**                                   | **Não** é suboperador de runtime                             | Build-time                                                                         | Fonte carregada via `next/font/google` e **self-hospedada no bundle** Next (arquivos servidos pela app). Fetch Google no build de CI pode ocorrer; **runtime do usuário não chama Google Fonts** | N/A — documentar se o pipeline de build aceitar fetch externo                                                                    |
| **Google Identity (OAuth 2.0)**                         | Operador (IdP)                                               | Global (Google)                                                                    | Login/cadastro: e-mail, identificador da conta (`sub`), nome, foto de perfil e `email_verified` no Authorization Code; App não armazena refresh token Google                                     | [ ] DPA / termos Google Cloud + aviso na política quando OAuth estiver em produção                                               |
| **Anthropic** (opcional, em `AI_PROVIDER`)              | Operador (IA generativa)                                     | Global (EUA)                                                                       | Texto enviado pelos use cases que chamam o AI Service (prompt) e resposta; cópia em `AiLog` por 90 dias                                                                                          | [ ] DPA / termos Anthropic **antes** de habilitar em produção · desligado por padrão                                             |
| **OpenAI** (opcional, em `AI_PROVIDER`)                 | Operador (IA generativa)                                     | Global (EUA)                                                                       | Texto enviado pelos use cases que chamam o AI Service (prompt) e resposta; cópia em `AiLog` por 90 dias                                                                                          | [ ] DPA / termos OpenAI **antes** de habilitar em produção · desligado por padrão                                                |
| **Serviços de push do navegador** (opcional, `VAPID_*`) | Operador (entrega de notificação)                            | Global (Google FCM, Mozilla, Apple)                                                | Conteúdo da notificação (`title`, `text`, `link`) e o `endpoint` do aparelho; o app não envia dado de cadastro                                                                                   | [ ] Termos de cada serviço; desligado sem `VAPID_*`                                                                              |
| **Cloudflare Turnstile** (opcional, `TURNSTILE_*`)      | Operador (captcha)                                           | Global (Cloudflare, EUA)                                                           | IP e sinais do navegador de quem abre cadastro, login ou recuperação de senha; o app envia só o token, sem dado de cadastro                                                                      | [ ] DPA / termos Cloudflare e citação na política **antes** de ligar; desligado por padrão                                       |
| **Métricas (Umami)** (opcional, `ANALYTICS_*`)          | Nenhum, se a instância for sua; operador, se for de terceiro | Onde a instância roda                                                              | Página visitada, site de origem, idioma, tamanho da tela, IP e navegador (o Umami usa os dois para contar visitantes); sem cookie e sem os parâmetros do endereço                                | [ ] Citação na política **antes** de ligar; desligado por padrão                                                                 |
| **Stripe** (opcional, `STRIPE_*`)                       | Operador (pagamentos) e controladora do que a lei exige dela | Global (EUA)                                                                       | E-mail de quem compra, produto ou plano, valor e id da compra ou da conta; os dados do cartão ou do Pix vão direto do navegador para a Stripe e não passam pelo app                              | [ ] DPA / termos Stripe e citação na política **antes** de ligar; desligado por padrão                                           |

## Atividades de tratamento (resumo)

| Atividade                        | Sistemas                                          | Observação                                                                 |
| -------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------- |
| Cadastro / login / sessão        | App + Mongo (+ Google OAuth opcional)             | Cookie HttpOnly; JWT com `jti`; IdP Google quando configurado              |
| Upload / leitura de imagens      | App + Spaces (+ Mongo metadados)                  | Bucket privado; leitura via URL assinada (SEC-C01)                         |
| Exportação de dados do titular   | App                                               | JSON da conta (PRIV-I01)                                                   |
| Exclusão de conta                | App + Spaces + Mongo                              | Imediata no online (PRIV-C04)                                              |
| Notificações e push (opcional)   | App + Mongo + serviço de push do navegador        | Sino sempre; push só com `VAPID_*`; cada aparelho assina por conta própria |
| Chamadas de IA (opcional)        | App + Anthropic e/ou OpenAI + Mongo (`AiLog`)     | Flag `ai_enabled`; log com retenção de 90 dias e exportável                |
| Compras e assinaturas (opcional) | App + Stripe + Mongo (`Purchase`, `Subscription`) | Só com `STRIPE_*`; o app não vê os dados do cartão                         |
| Health / scripts admin           | App / CLI                                         | Scripts admin recusados em production (SEC-I16)                            |

## Transferência internacional

Spaces em **nyc3** implica transferência para os EUA. Transparência na política pública; medidas contratuais = PRIV-C05 (mitigado: ToS/DPA na conta DO).

## Retenção

Ver `docs/operators/retention.md` (PRIV-I03).

## DPIA / incidentes

- DPIA de imagens: `docs/operators/dpia-images.md` (PRIV-C03 residual).
- Playbook de incidente / ANPD: `docs/operators/incident-response.md` (PRIV-I08).

## Revisão

Atualizar esta tabela quando o host de produção, o Mongo gerenciado ou o provedor de e-mail forem escolhidos. Contratos assinados ficam fora do git (marcar checkboxes acima).
