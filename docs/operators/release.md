# Versão e changelog

A versão mora em `package.json` e muda **só na PR de versão**. Motivo: cada mudança de `version` recarrega os clientes abertos ([`pwa.md`](pwa.md#publicar-uma-versão-e-forçar-a-atualização)), e duas PRs que sobem a versão entram em conflito.

## Em toda PR

- Mudou algo que o usuário ou o operador percebe? Acrescente uma linha em `## [Não lançado]` do [`CHANGELOG.md`](../../CHANGELOG.md), em **Adicionado**, **Alterado**, **Corrigido**, **Removido** ou **Segurança**.
- Escreva o efeito, não a implementação: "Uploads aceitam até 10 MB", não "Aumenta limite do body parser".
- Refatoração, teste e documentação interna não entram.
- **Não** altere `version`.

## PR de versão

Uma issue e uma PR só para isso, com o título `Versão x.y.z`:

1. Escolha o número pelo que está em `[Não lançado]`:

    | Sobe    | Quando                                                                           |
    | ------- | -------------------------------------------------------------------------------- |
    | `patch` | Só correções                                                                     |
    | `minor` | Recurso novo ou mudança compatível                                               |
    | `major` | Quem usa ou opera precisa agir: contrato da API, variável obrigatória, migração. |

    Antes da `1.0.0`, mudança incompatível sobe `minor`.

2. `npm version <patch|minor|major> --no-git-tag-version` (altera `package.json` e `package-lock.json`).
3. No `CHANGELOG.md`, renomeie `## [Não lançado]` para `## [x.y.z] - AAAA-MM-DD` e abra uma seção `## [Não lançado]` vazia acima.
4. Atualize a versão do snapshot em [`CONTEXT.md`](../../CONTEXT.md).
5. `npm test`: `tests/conventions/release.test.ts` acusa versão sem changelog e arquivos com números diferentes.

## Depois do merge

Faça o deploy. `GET /api/v1/version` passa a devolver a versão nova, e os clientes abertos mostram "Nova versão disponível" e recarregam em até 5 minutos (a recarga espera enquanto houver um campo em foco). Deploy sem PR de versão não recarrega ninguém: serve para mudança que o usuário não precisa receber na hora.

## Projeto novo a partir do boilerplate

Apague as entradas do boilerplate e deixe `## [Não lançado]` seguida de `## [x.y.z] - AAAA-MM-DD`, com a versão inicial do seu produto. Se ela não for a do `package.json`, rode `npm version x.y.z --no-git-tag-version` e atualize o `CONTEXT.md`, mantendo a linha "Versão do app".
