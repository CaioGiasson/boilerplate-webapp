# Captcha (Cloudflare Turnstile, opcional)

Pede uma prova de que há uma pessoa no **cadastro**, no **login** e na **recuperação de senha**. Quase sempre ela é automática; em caso de dúvida, a Cloudflare mostra uma caixa para marcar. Sem as chaves o app funciona como antes: nenhum script de fora, nenhuma origem a mais na CSP, nenhum campo exigido na API.

O limite de tentativas ([`rateLimit.middleware.ts`](../../src/middleware/rateLimit.middleware.ts)) continua valendo com ou sem captcha. Com ele ligado, cada IP pode conferir no máximo 30 tokens por minuto, somando os três formulários.

## Ligar

1. No painel da Cloudflare, em **Turnstile**, crie um widget no modo **Managed** e liste os domínios do app. É a Cloudflare que recusa o widget em outro domínio. O site não precisa estar atrás dela.
2. Preencha as duas variáveis e reinicie o app (não precisa de build novo):

    | Variável               | O que é                                        |
    | ---------------------- | ---------------------------------------------- |
    | `TURNSTILE_SITE_KEY`   | chave pública, vai para o navegador            |
    | `TURNSTILE_SECRET_KEY` | **segredo**, usado pelo servidor para conferir |

    Com só uma das duas o app não inicia.

3. Antes de ligar em produção, cite a Cloudflare na política de privacidade (`content/legal/privacy.*.md`): o navegador de quem abre essas telas fala direto com ela. Ver [suboperadores](subprocessors-ropa.md) e [transferências](transfers.md).

Para experimentar em desenvolvimento, use as [chaves de teste da Cloudflare](https://developers.cloudflare.com/turnstile/troubleshooting/testing/), que sempre aceitam, sempre recusam ou sempre pedem a caixa. Com `ENVIRONMENT=prod` elas são recusadas (503).

**Desligar:** apague as duas variáveis e reinicie.

## Como funciona

- A página lê a chave pública a cada requisição e o widget entra no formulário (`useCaptcha`). Ao enviar, a tela espera o token por até 30 s.
- O servidor confere o token depois do limite de tentativas e da validação dos campos (`assertCaptcha`). Cada token vale **uma vez**, por 5 minutos e **só no formulário de origem**.
- **Sem resposta da Cloudflare, ninguém passa** (503). Se ela ficar fora do ar por muito tempo, desligue o captcha.
- Quem já está com a sessão aberta não é afetado. O login com Google, o código do 2FA e a troca da senha com o código do e-mail não pedem captcha.

**Cliente sem navegador** (aplicativo, script, integração): com o captcha ligado, essas três rotas exigem `captchaToken` no corpo, e só um navegador consegue um.

## Proteger outro formulário

1. Acrescente o nome em `CaptchaAction` (`src/services/Captcha/captcha.port.ts`): letras, números, `_` e `-`, até 32 caracteres. Evite palavras como `password`, que o log esconde.
2. Na página, passe `captchaSiteKey={getTurnstileConfig()?.siteKey}`. No formulário, use `useCaptcha(captchaSiteKey, 'nome')`: `field` antes do botão e o envio dentro de `withToken`.
3. Na rota, chame `await assertCaptcha(request, dependencies.captchaService, body, 'nome')` depois da validação do corpo.

## Problemas

| Sintoma                                                                              | Causa provável                                                                          |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| O app não inicia: `TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be set together` | falta uma das chaves                                                                    |
| A tela diz que não confirmou, e nenhum pedido chega ao servidor                      | domínio fora da lista do widget na Cloudflare, ou bloqueador de anúncios                |
| 503, com `Turnstile answered … server key rejected`                                  | chave secreta errada                                                                    |
| 503, com `Turnstile testing keys do not protect production`                          | chaves de teste com `ENVIRONMENT=prod`                                                  |
| 503, com `turnstile is temporarily unavailable`                                      | cinco falhas seguidas, com o motivo nas linhas anteriores; o app volta a tentar em 30 s |
| 503, com outra mensagem                                                              | o servidor não alcança `challenges.cloudflare.com`                                      |
| 400 para todos, com `Turnstile gave no reason for a refusal`                         | algo no caminho, como um proxy de saída, responde no lugar da Cloudflare                |
| `Turnstile rejected a token` no log                                                  | robô, token vencido ou repetido: o motivo está em `errorCodes`                          |
| `Turnstile token came from another form` no log                                      | token de um formulário usado em outro                                                   |

`npm run healthcheck` confere se as duas chaves existem, sem chamar a Cloudflare.
