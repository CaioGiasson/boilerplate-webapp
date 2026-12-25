# Moderação

Módulo opcional, **desligado por padrão**: denúncia, remoção, recurso e banimento, com fila em `/admin` → aba **Moderação**. Só a administração remove; nenhuma quantidade de denúncias tira algo do ar sozinha.

## Ligar e desligar

```bash
npm run toggle-feature-flag -- moderation_enabled
# produção
npm run toggle-feature-flag -- moderation_enabled --confirm
```

Vale em até 30 s, sem reiniciar. Ao **atualizar** um projeto, rode antes `npm run prisma:push` (coleções `ModerationCase` e `ContentReport`).

Desligado, a aba some e denúncias e decisões são recusadas (403 `MODERATION_DISABLED`). O que já foi decidido **continua valendo**: quem está banido não entra, e o link de recurso funciona. Para desfazer ou responder, ligue de novo.

## Como funciona

| Passo    | Quem             | O que acontece                                                                                       |
| -------- | ---------------- | ---------------------------------------------------------------------------------------------------- |
| Denúncia | Conta confirmada | Uma por pessoa e conteúdo. Abre um caso, ou reabre o que foi dispensado. O dono não fica sabendo     |
| Dispensa | Admin            | Fecha as denúncias. O dono não é avisado                                                             |
| Remoção  | Admin            | Tira o conteúdo do ar. O dono recebe o motivo e o link para recorrer, no sino e no e-mail confirmado |
| Recurso  | Dono             | Um por remoção, em `/appeal`, sem precisar entrar. Volta para a fila                                 |
| Resposta | Admin            | **Desfazer remoção** devolve o conteúdo; **Negar recurso** mantém. Nos dois casos o dono é avisado   |

Toda decisão exige um motivo e fica no histórico do caso e na [auditoria](audit-log.md). O dono lê o motivo: não escreva nele quem denunciou.

O link de recurso vale 180 dias e serve só para ler a decisão e recorrer. Trocar `JWT_SECRET` invalida os links já enviados.

## Banir uma conta

É o único tipo de conteúdo que vem pronto: remover uma conta é bani-la. Use o botão **Banir** na aba **Usuários**, com ou sem denúncia.

- As sessões caem na hora e a conta não entra por nenhum caminho (senha, Google, link de acesso do admin), nem para pedir a exclusão.
- Ao tentar entrar com a senha certa ou com o Google, a pessoa vai para a página do recurso, com o motivo. É assim que ela descobre se não tem e-mail confirmado.
- Admin não pode ser banido: rebaixe antes com `npm run change-user-role`. E conta banida não vira admin nem é liberada no login restrito: desfaça o banimento antes.
- O banimento é da **conta**. Nada impede a pessoa de criar outra com um e-mail diferente.
- Enquanto banida, a pessoa não consegue exportar nem excluir os dados pelo app: atenda esses pedidos pelo canal de privacidade.

## Moderar o conteúdo do seu app

O boilerplate não mostra uma pessoa para outra, então nenhuma tela dele abre a denúncia. Para um conteúdo novo, por exemplo `post`:

1. Acrescente `'post'` em `MODERATED_CONTENT_TYPES` (`src/constants/moderation.ts`). O TypeScript passa a cobrar os passos 2 e 3.
2. Em `src/useCases/shared/moderatedContent.ts`, diga como achar o dono (`find`) e como tirar do ar (`setRemoved`). Guarde uma data no model, como `removedAt`, e **esconda o removido em todas as consultas públicas**: o módulo não faz isso por você.
3. Escreva os textos do tipo: e-mails em `src/constants/emailTexts.ts`, e `moderation.contentTypes` e `moderation.appealHeading` em `src/constants/texts/`.
4. Abra `ReportDialog` (`src/components/moderation/ReportDialog.tsx`) no menu do conteúdo, com `contentType` e `contentId`.
5. Se o conteúdo aparece para o próprio dono depois de removido, mostre que está fora do ar.

O caso mostra ao admin o dono, as denúncias e o recurso, não o conteúdo em si. Quando o tipo tiver uma página, ponha o link em `ModerationCaseDialog`.

## Dados pessoais

| Tema       | Regra                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exportação | O titular recebe as decisões sobre ele, o próprio recurso e as denúncias que fez. **Nunca** quem o denunciou, nem que houve denúncia em análise ou dispensada |
| Retenção   | Caso dispensado e sem mudança vence junto com a auditoria (`AUDIT_LOG_RETENTION_DAYS`, 365 dias). Remoção em vigor fica                                       |
| Exclusão   | Na exclusão definitiva da conta, saem as denúncias que ela fez e os casos sobre ela, mesmo com recurso à espera: responda antes dos 30 dias                   |

Antes de ligar, diga nos termos o que é proibido e na política de privacidade que denúncias e decisões são guardadas. Material de abuso infantil tem procedimento próprio: [csam.md](csam.md).
