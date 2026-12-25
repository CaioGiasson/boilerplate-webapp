# Administração de contas e impersonamento

Decisão: [ADR-013](../adr/013-admin-role-and-impersonation.md).

## Papéis

| Papel   | Acesso                                                                                                                           |
| ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `USER`  | Padrão. Conta sem o campo `role` também conta como `USER`                                                                        |
| `ADMIN` | `/admin`: usuários, auditoria, [moderação](moderation.md) e [compras](billing.md) (se ligadas); links de acesso (impersonamento) |

## Criar ou remover um admin

```bash
npm run promote-admin -- pessoa@example.com
# produção
npm run promote-admin -- pessoa@example.com --confirm
npm run change-user-role -- pessoa@example.com USER --confirm
```

`promote-admin` cria a conta se ela não existe ([primeiro acesso](login-access.md#primeiro-acesso)). Confirme a identidade de quem pediu antes de promover. Não existe rota que faça isso. Rebaixar um admin invalida na hora os links de impersonamento que ele emitiu e ainda não expiraram.

## Backfill do campo `role`

```bash
npm run user-role:backfill -- --dry-run
npm run user-role:backfill -- --confirm
```

Grava `USER` nas contas sem o campo. O app funciona sem rodar; o backfill uniformiza o dado.

## Acessar uma conta (suporte)

1. Entre como admin e abra **Administração** no menu da conta.
2. Na linha do usuário, use **Copiar link de acesso**. O link vale **10 minutos** e não pode ser emitido para si mesmo nem para outro admin.
3. Abra o link em uma **janela anônima** (sem sessão ativa; com sessão a resposta é 409 e nada muda).
4. Uma faixa vermelha mostra o alvo e o tempo restante. **Sair** encerra a sessão. Nada do que exige senha ou e-mail está disponível (troca de senha/e-mail, verificação de e-mail, exclusão e decisão de quarentena, exportação, sessões, assinar push) e responde 403. Perfil (nome, nickname, foto), tema/idioma e notificações continuam editáveis: o admin age como o usuário.

Boas práticas: não cole o link em canais compartilhados; use só com o consentimento do titular ou base legal de suporte; registre o motivo no ticket.

## Investigar uso indevido

Emissão e uso do link ficam na [auditoria](audit-log.md): `admin.impersonation_token_created` e `auth.impersonation_started`, com quem emitiu, o alvo e o IP, nunca o token. Veja também [incident-response.md](incident-response.md).

## Limites conhecidos

- Não há revogação individual do link antes de 10 minutos, exceto: o alvo trocar a senha ou ser banido, o admin ser rebaixado ou o logout.
