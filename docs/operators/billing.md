# Compras e assinaturas com a Stripe (opcional)

Venda de produtos de **compra única** e de **planos por assinatura**, com cartão, Pix e o que mais a sua conta da Stripe aceitar. A pessoa paga na página da Stripe: o app nunca vê os dados do cartão. Sem as chaves nada aparece, e `/store` responde 404.

## Ligar

1. Rode `npm run prisma:push` (coleções `Purchase` e `Subscription`).
2. No painel da Stripe, em **Configurações → Formas de pagamento**, ligue as que você quer. Quais existem (o Pix, por exemplo) depende do país e da conta. O app não escolhe por você.
3. Em **Desenvolvedores → Webhooks**, crie um destino para `https://SEU-DOMINIO/api/v1/webhooks/stripe` com estes eventos:

    - `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`
    - `charge.refunded`, `refund.updated`, `refund.failed`
    - `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`, `charge.dispute.funds_withdrawn`, `charge.dispute.funds_reinstated`
    - `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`

4. Preencha as duas variáveis e reinicie:

    | Variável                | O que é                                                                                                                                                                                                                                                                |
    | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `STRIPE_SECRET_KEY`     | **segredo**. Prefira uma chave restrita (`rk_…`): escrita em Checkout Sessions e Refunds, e, para assinaturas, em Customers, Products, Prices, Subscriptions e Customer portal; leitura em PaymentIntents, Charges e Disputes. Se faltar uma permissão, o log diz qual |
    | `STRIPE_WEBHOOK_SECRET` | **segredo** do destino criado no passo 3 (`whsec_…`)                                                                                                                                                                                                                   |

    Com só uma das duas o app não inicia. Com `ENVIRONMENT=prod`, chave de teste é recusada.

5. Antes de vender: cite a Stripe na política de privacidade (`content/legal/privacy.*.md`; ver [suboperadores](subprocessors-ropa.md) e [transferências](transfers.md)) e escreva nos termos a regra de arrependimento e reembolso e, com assinaturas, a renovação automática e como cancelar.

**Desligar:** apague as duas variáveis e reinicie. As compras ficam no banco, mas nenhuma mudança na Stripe chega até religar. Ao religar, a tarefa periódica acerta as dos últimos 120 dias.

## Experimentar

- **Sem conta:** `npm run demo` traz uma Stripe simulada ([demo](demo.md)).
- **Com o modo de teste da Stripe:** use a chave `sk_test_…` e repasse os eventos com a [CLI da Stripe](https://docs.stripe.com/stripe-cli): `stripe listen --forward-to localhost:3000/api/v1/webhooks/stripe`. Ela mostra o `whsec_…` a usar. O cartão `4242 4242 4242 4242` sempre passa.

Faça ao menos uma compra, um reembolso, um pagamento recusado, uma assinatura, uma troca de plano, um cancelamento e a exclusão de uma conta que assina, com a mesma chave restrita que vai para produção, no modo de teste antes de vender.

## Como funciona

A Stripe é a fonte da verdade. O webhook, a volta da pessoa à loja, o admin e a tarefa `billing.sweep` chamam a mesma função (`SyncPurchase`), que pergunta à Stripe como está o pagamento e acerta a entrega. Por isso aviso repetido, fora de ordem ou perdido não entrega duas vezes nem deixa de entregar.

- **Preço e quantidade** vêm do servidor e ficam gravados na compra.
- **Pix e boleto** ficam em "aguardando" até a Stripe confirmar. A pessoa recebe o aviso no sino e por e-mail.
- **A página de pagamento** vale 1 hora. Clicar de novo em comprar volta para a mesma página.
- **`billing.sweep`** roda a cada 15 minutos: confere as compras em aberto e, uma vez por dia, as pagas nos últimos 120 dias. São até 50 de cada por vez, o que basta para umas 40 vendas por dia. Acima disso a conferência diária das pagas atrasa (a entrega não): aumente `BATCH` em `sweepBilling`.

## Reembolso e contestação

- **Reembolso:** em `/admin` → **Compras**, total ou parcial. O produto é recolhido na mesma proporção. Reembolso feito no painel da Stripe tem o mesmo efeito. Quem usava o espaço extra não perde arquivos: só não consegue enviar novos enquanto estiver acima da cota.
- **Reembolso que volta:** o banco pode recusar o dinheiro dias depois. O produto é entregue de novo e todos os admins são avisados, para combinar outra forma de devolver.
- **Contestação** (a pessoa reclamou no banco): o produto fica suspenso e todos os admins são avisados. Responda **no painel da Stripe**, dentro do prazo. Ganhou, o produto volta. Perdeu, fica recolhido. A conta da pessoa não é bloqueada.
- Compra contestada não pode ser reembolsada.
- Duas contestações da mesma compra ao mesmo tempo geram um aviso só. O painel da Stripe mostra as duas.
- Todo reembolso feito pelo app fica na [auditoria](audit-log.md) (`admin.purchase_refunded`).

## Acrescentar um produto

1. Uma linha em `PRODUCTS` (`src/constants/products.ts`): o que entrega, quanto, preço na menor unidade da moeda (centavos, no real) e moeda.
2. Nome e descrição em `billing.products`, nos três idiomas (`src/constants/texts`).
3. Se entrega algo novo, acrescente o tipo em `ProductDelivery` e a função em `src/useCases/shared/productDelivery.ts`. Ela recebe quantas unidades somar, ou tirar quando o número é negativo, e roda na transação da compra: só banco, com soma atômica, e sem falhar quando a pessoa já não tem o que tirar.

**Nunca renomeie nem apague uma chave:** ela está gravada nas compras. Para parar de vender, use `retired: true`. Mudar o preço não afeta compras já abertas.

## Assinaturas

Cada pessoa tem uma assinatura, por mês ou por ano. Ela assina na página da Stripe e faz o resto no **portal da Stripe**, pelo botão "Gerenciar assinatura": trocar de plano, cancelar, trocar o cartão e ver as faturas.

- **Você não cadastra nada na Stripe.** O app cria produtos, preços e a configuração do portal a partir de `src/constants/plans.ts`, na primeira vez em que são usados. Mudanças feitas pelo painel nessa configuração do portal são desfeitas quando os planos mudam no código.
- **Ligue no painel da Stripe** a opção de limitar cada cliente a uma assinatura (configurações do Checkout). O app já fecha a página anterior ao abrir outra; essa opção evita a **cobrança em dobro** quando a pessoa abre duas ao mesmo tempo.
- **Mais de um app na mesma conta da Stripe:** troque `STRIPE_PLAN_PREFIX` antes da primeira venda, e nunca depois.
- **Troca de plano:** para um mais caro vale na hora, com a diferença cobrada; para um mais barato, ou de ano para mês, no fim do período.
- **Cancelamento:** o plano vale até o fim do que já foi pago.
- **Pagamento recusado:** a pessoa é avisada e mantém o plano enquanto a Stripe tenta de novo. Quantas vezes, e o que acontece depois, você escolhe no painel (configurações de cobrança). Assinatura suspensa ou encerrada perde os benefícios; os arquivos ficam.
- **Conta excluída ou banida:** a renovação é cancelada pela `billing.sweep`, em até 15 minutos; se a Stripe estiver fora do ar, o app tenta de novo a cada hora. Com pagamento atrasado, a assinatura termina na hora. Nada é devolvido sozinho. Se a conta volta, a pessoa desfaz o cancelamento no portal ou assina de novo.
- **Reembolso e contestação de uma mensalidade** se resolvem no painel da Stripe e não mexem no plano: para tirar o acesso, cancele a assinatura lá. A aba **Compras** do admin mostra só compras únicas.
- **`billing.sweep`** confere as assinaturas uma vez por dia, e a cada 15 minutos quem abriu a página de assinar nas últimas 2 horas, até 50 por vez. Isso basta para umas 4.500 assinaturas; acima disso, aumente `BATCH`.

### Acrescentar um plano ou benefício

1. Uma linha em `PLANS` (`src/constants/plans.ts`), com o preço por mês e por ano, e o nome e a descrição em `billing.plans`, nos três idiomas.
2. Benefício novo: um campo em `Plan`. No servidor, leia com `SubscriptionRepository.findActivePlan`, que devolve `null` para quem não tem assinatura em dia.

**Nunca renomeie nem apague uma chave.** Para parar de vender, use `retired: true`: quem já assina continua. Preço novo vale para quem assinar depois; quem já assina fica no antigo até trocar de plano.

## Dados e exclusão de conta

`Purchase` guarda produto, valor, situação e os ids da Stripe, sem nome, e-mail nem cartão. Entra na exportação de dados. Quando a conta é excluída, a compra **fica**, ligada à conta anonimizada, porque é registro financeiro. `Subscription` guarda plano, situação, datas e o id do cliente na Stripe, e segue a mesma regra. O cliente na Stripe tem o e-mail da pessoa: apague pelo painel dela quando for o caso. O app não apaga as antigas: defina o prazo legal do seu caso ([retenção](retention.md)).

## Problemas

| Sintoma                                                        | Causa provável                                                                                                                                                               |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O app não inicia: `STRIPE_… must be set together`              | falta uma das chaves                                                                                                                                                         |
| O painel da Stripe mostra 400 no webhook (`INVALID_SIGNATURE`) | `STRIPE_WEBHOOK_SECRET` de outro destino, ou um proxy que altera o corpo                                                                                                     |
| Compra paga demora até 15 minutos para ser entregue            | o webhook não chega: confira o destino, os eventos e se `JOBS_WORKER` está ligado, porque foi ele que a acertou                                                              |
| 502, com `Stripe failed: StripePermissionError`                | falta permissão na chave restrita                                                                                                                                            |
| 502, com `Stripe failed: StripeAuthenticationError`            | chave revogada ou errada                                                                                                                                                     |
| 503, com `stripe is temporarily unavailable`                   | falhas seguidas, com o motivo nas linhas anteriores; o app volta a tentar em 30 s                                                                                            |
| `Payment not found at the provider` no log                     | a compra ou a assinatura é de outra conta ou de outro modo (teste ou produção) da Stripe. Não impede uma compra nova; a assinatura fica como estava até a chave certa voltar |

`npm run healthcheck` confere se as duas chaves existem, sem chamar a Stripe.
