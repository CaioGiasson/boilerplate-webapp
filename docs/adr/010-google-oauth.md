# ADR-010 — Login Google OAuth (Authorization Code)

- **Status:** Aceito
- **Data:** 2026-08-26

## Contexto

O produto precisa de login/cadastro social sem abandonar a sessão JWT em cookie (ADR-001). Contas existentes com o mesmo e-mail devem poder vincular o Google sem abrir a conta a quem não é o dono.

## Decisão

- OAuth 2.0 Authorization Code com Google Identity; env `GOOGLE_OAUTH_*` (opcional — botão oculto se incompleto).
- A conta é achada pelo **e-mail** exato (`googleLinkedAt` marca o vínculo, `passwordHash` é opcional), mas quem abre é o **identificador da conta Google** (`sub`, em `googleSub`). Outra conta Google com o mesmo e-mail passa pela tela de vínculo, com a senha.
- Vínculo anterior ao `googleSub`: entra se o Google confirmou o e-mail, e o login guarda o `sub`. Sem a confirmação, pede a senha.
- Vínculo **sem senha** só quando os dois lados confirmaram o mesmo e-mail: `emailVerifiedAt` na conta e `email_verified` no Google (`canLinkWithoutPassword`). Pede a senha (`pending_link`) se a conta não confirmou o e-mail, se há troca de e-mail em andamento, se o e-mail do Google é só o pendente, se o 2FA está ligado, se o Google não confirmou o e-mail ou se a pessoa já desvinculou o Google (`googleUnlinkedAt`).
- Conta sem senha vincula com o e-mail confirmado pelo Google. Sem essa confirmação, ou com outra conta Google, volta ao login com o aviso para criar uma em "Esqueci a senha". Se o e-mail da conta ainda não era confirmado, criar a senha pelo link o confirma e desfaz o vínculo Google anterior.
- A tela de vínculo pede a senha e, com 2FA ligado, também o segundo fator.
- Conta achada pelo e-mail pendente só entra: a troca é cancelada e o Google não é vinculado, porque o login não a acharia pelo e-mail atual.
- Conta em exclusão segue a mesma regra: o Google só abre a decisão (cancelar ou manter) se já está vinculado ou se poderia vincular sem senha. Nos outros casos a pessoa volta ao login com senha, que também pede o 2FA.
- Todo vínculo manda um e-mail próprio, no lugar do de novo acesso, quando a conta tem o e-mail confirmado, e grava `user.google_linked` na auditoria.
- Desvincular fica no perfil e pede a senha (`POST /users/me/google/unlink`). Conta sem senha cria uma antes. Avisa por e-mail, grava `user.google_unlinked` e mantém as sessões abertas.
- State e pending flows em cookies HttpOnly assinados (jose); callback redireciona para UI de onboarding ou vínculo.
- Sessão pós-sucesso reutiliza JWT + `ActiveSession` (ADR-001).

## Consequências

### Positivas

- Mesmo modelo de sessão do login clássico.
- Feature degradável sem vars Google.

### Negativas

- Google torna-se suboperador de auth (RoPA).
- Troca de e-mail desvincula Google (match por e-mail).
- Trocar a senha não desvincula o Google.
- Quem troca o e-mail no próprio Google deixa de ser achado pelo antigo: a busca é pelo e-mail, não pelo `sub`.
- O vínculo automático confia no `email_verified` do Google. Para e-mail de fora do Gmail e do Workspace, ele vale do momento em que o Google conferiu: quem perdeu o endereço depois ainda entraria. O aviso por e-mail reduz esse risco, não o elimina.

### Por que conta não confirmada pede a senha

Alguém pode cadastrar o e-mail de outra pessoa com uma senha própria e esperar. Se o Google da dona vinculasse sozinho, os dois entrariam na mesma conta. A proteção acaba se a dona confirmar o e-mail de um cadastro que não fez: por isso o e-mail de confirmação pede que quem não se cadastrou ignore a mensagem.

## Referências

- `tasks/refinamento-login-google.md`
- `src/services/GoogleOAuth/`
- Issues #184–#191
