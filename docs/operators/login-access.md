# Login restrito e primeiro admin

Para um painel interno, em que só entra quem você escolhe. Vem **desligado**. Tudo é gravado no banco pelos comandos e vale na hora, sem reiniciar o app e sem variável de ambiente.

```bash
npm run promote-admin -- voce@example.com
npm run user-allow -- pessoa@example.com
npm run restrict-login -- on
```

Em produção, acrescente `--confirm`. Com Docker: `docker compose exec app npm run user-allow -- pessoa@example.com --confirm`.

## Comandos

| Comando                                     | O que faz                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm run promote-admin -- <email>`          | Promove a conta a ADMIN. Se ela não existe, cria                                                       |
| `npm run user-allow -- <email>`             | Libera a pessoa. Se a conta não existe, cria                                                           |
| `npm run user-revoke -- <email>`            | Tira a liberação e encerra as sessões. Recusa admin: rebaixe antes com `npm run change-user-role`      |
| `npm run restrict-login -- on\|off\|status` | Liga, desliga ou mostra a situação. `on` exige um admin e encerra as sessões de quem não está liberado |

Cada mudança entra na [auditoria](audit-log.md).

## Com o login restrito

- Entram admins e pessoas liberadas, por senha, com 2FA ou pelo Google. As outras veem um aviso, só depois de provar quem são.
- O cadastro fica fechado, com senha e com Google. A liberação cria a conta, então ninguém cadastra antes o e-mail de quem foi convidado.
- A liberação acompanha a conta, mesmo que a pessoa troque de e-mail.
- Não dá para rebaixar o último admin.

## Primeiro acesso

A conta criada por comando não tem senha. A pessoa cria a dela em **Esqueci minha senha**, na tela de login, ou entra com o Google. O e-mail precisa estar funcionando ([email.md](email.md)); sem ele, use `npm run change-user-password`.

Confira o endereço antes de rodar: quem controla a caixa de entrada controla a conta. O comando dá o e-mail como confirmado. Se já existia uma conta **não confirmada** com ele, a senha, o 2FA, as sessões, os aparelhos com notificação e um pedido de exclusão deixam de valer, porque podem ser de outra pessoa.

## Limites

- A conta criada por comando não tem data de nascimento nem aceite dos termos. Se o seu app depende deles, peça no primeiro acesso.
- Ligar leva alguns segundos: o comando espera os logins que já corriam e encerra essas sessões também.
- Uma conta no prazo de exclusão pode ser liberada: a pessoa entra e decide se cancela a exclusão.
- O link de acesso gerado por um admin ([admin.md](admin.md)) funciona para qualquer conta.
- Desligar não encerra sessões nem apaga a lista.
- A regra vale ao entrar. As sessões abertas são encerradas pelos comandos, então não mude `loginAllowedAt` ou a flag `login_restricted` direto no banco.
