# ADR-010 — Login Google OAuth (Authorization Code)

- **Status:** Aceito
- **Data:** 2026-08-26

## Contexto

O produto precisa de login/cadastro social sem abandonar a sessão JWT em cookie (ADR-001). Contas existentes com o mesmo e-mail devem poder vincular o Google sem abrir a conta a quem não é o dono.

## Decisão

- OAuth 2.0 Authorization Code com Google Identity; env `GOOGLE_OAUTH_*` (opcional — botão oculto se incompleto).
- Identidade App casa pelo **e-mail** exato; flag `googleLinkedAt`; `passwordHash` opcional.
- Vínculo **sem senha** só quando os dois lados confirmaram o mesmo e-mail: `emailVerifiedAt` na conta e `email_verified` no Google (`canLinkWithoutPassword`). Pede a senha (`pending_link`) se a conta não confirmou o e-mail, se há troca de e-mail em andamento, se o e-mail do Google é só o pendente, se o 2FA está ligado ou se o Google não confirmou o e-mail.
- Conta sem senha vincula com o e-mail confirmado pelo Google. Sem essa confirmação, a saída é definir uma senha em "Esqueci minha senha".
- Conta em exclusão segue a mesma regra: o Google só abre a decisão (cancelar ou manter) se já está vinculado ou se poderia vincular sem senha. Nos outros casos a pessoa volta ao login com senha, que também pede o 2FA.
- Todo vínculo manda um e-mail próprio, no lugar do de novo acesso, quando a conta tem o e-mail confirmado, e grava `user.google_linked` na auditoria.
- State e pending flows em cookies HttpOnly assinados (jose); callback redireciona para UI de onboarding ou vínculo.
- Sessão pós-sucesso reutiliza JWT + `ActiveSession` (ADR-001).

## Consequências

### Positivas

- Mesmo modelo de sessão do login clássico.
- Feature degradável sem vars Google.

### Negativas

- Google torna-se suboperador de auth (RoPA).
- Troca de e-mail desvincula Google (match por e-mail).
- Ainda não há como desvincular pela tela, e trocar a senha não desvincula.
- O vínculo automático confia no `email_verified` do Google. Para e-mail de fora do Gmail e do Workspace, ele vale do momento em que o Google conferiu: quem perdeu o endereço depois ainda entraria. O aviso por e-mail reduz esse risco, não o elimina.

### Por que conta não confirmada pede a senha

Alguém pode cadastrar o e-mail de outra pessoa com uma senha própria e esperar. Se o Google da dona vinculasse sozinho, os dois entrariam na mesma conta. A proteção acaba se a dona confirmar o e-mail de um cadastro que não fez: por isso o e-mail de confirmação pede que quem não se cadastrou ignore a mensagem.

## Referências

- `tasks/refinamento-login-google.md`
- `src/services/GoogleOAuth/`
- Issues #184–#191
