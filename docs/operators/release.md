# Release, versão e changelog

São dois números, com papéis diferentes:

| Número              | Onde                                  | Para que serve                                      | Quando muda                         |
| ------------------- | ------------------------------------- | --------------------------------------------------- | ----------------------------------- |
| **Release**: `v12`  | Tag do git, página no GitHub e imagem | Pôr no ar e voltar (`./app.sh rollback v12`)        | A cada publicação, sozinho          |
| **Versão**: `1.4.0` | `package.json` e `CHANGELOG.md`       | Contar o que mudou e recarregar os clientes abertos | Só na [PR de versão](#pr-de-versão) |

## Publicar uma release

O merge na `main` não publica nada: as PRs se acumulam até você acionar o workflow. Em **Actions > Release > Run workflow**, com a branch `main`:

| Campo    | O que faz                                                                                                                                      |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `action` | "só ver a lista" mostra as PRs que entrariam e não muda nada; "publicar" faz a release                                                         |
| `commit` | Vazio leva tudo. Para parar antes, o SHA do merge da última PR que deve entrar. Tirar uma PR do meio exige revertê-la                          |
| `runner` | "padrão" usa a variável `RUNNER` do repositório ou, sem ela, `ubuntu-latest`. [`self-hosted`](self-hosted-runner.md) só em repositório privado |

Ao publicar, o workflow:

1. dá o próximo número e cria a tag e a página, com a lista de PRs, marcada como "Pre-release";
2. constrói a imagem, [ensaia o deploy com ela](vm.md#conferir-antes-de-publicar) e a envia com o número;
3. aponta a `latest` para ela: é o que a VM instala, sozinha se a [atualização automática](vm.md#atualização-automática) estiver ligada;
4. espera até 30 minutos o site responder com o commit novo. Só então fica verde e tira a marca "Pre-release".

O passo 4 precisa da variável de repositório `APP_BASE_URL` (Settings > Secrets and variables > Actions > Variables), com a origem pública, sem barra no fim. **Sem ela, a release conta como boa assim que a imagem é publicada**, sem conferir site nenhum.

O workflow não roda lint nem testes: eles rodam [na sua máquina, antes do merge](pr-checks.md).

### Se ficar vermelho

- **Em "Publicar":** nada mudou em produção. Se foi passageiro, use "Re-run failed jobs". Se precisou de uma PR, faça outra release.
- **Se o GitHub recusar a tag:** o erro traz o comando para você criá-la; depois, "Re-run failed jobs".
- **Em "No ar":** a imagem saiu, mas o site não mostrou o commit novo. Na VM, veja `./app.sh auto-update status`. Se faltava instalar, rode `./app.sh update` e depois "Re-run failed jobs". Se a versão foi recusada, corrija por uma PR e faça outra release.

O número da que não foi ao ar não é reusado, e as PRs dela aparecem de novo na lista seguinte.

### Sem o GitHub Actions

Serve qualquer PC com Git, Docker e 15 GB livres. No Windows, use o Git Bash:

```bash
docker login ghcr.io -u <seu usuário>             # token clássico com write:packages
bash scripts/release/publish.sh check
bash scripts/release/publish.sh build <SHA>       # monta, sem publicar
bash scripts/release/publish.sh publish <SHA>     # envia. A VM instala sozinha, se a atualização automática estiver ligada
```

O `<SHA>` é o completo, de um commit da `main` mais novo que o do ar: o script não confere isso. Essa publicação não ganha número, tag nem página, e não passa pelo ensaio do deploy. Para voltar a ela, use o SHA.

## Changelog, em toda PR

- Mudou algo que o usuário ou o operador percebe? Acrescente uma linha em `## [Não lançado]` do [`CHANGELOG.md`](../../CHANGELOG.md), em **Adicionado**, **Alterado**, **Corrigido**, **Removido** ou **Segurança**.
- Escreva o efeito, não a implementação: "Uploads aceitam até 10 MB", não "Aumenta limite do body parser".
- Refatoração, teste e documentação interna não entram.
- **Não** altere `version`: cada mudança recarrega os clientes abertos ([`pwa.md`](pwa.md#publicar-uma-versão-e-forçar-a-atualização)), e duas PRs que a sobem entram em conflito.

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

Depois do merge, publique uma release. `GET /api/v1/version` passa a devolver a versão nova, e os clientes abertos mostram "Nova versão disponível" e recarregam em até 5 minutos (a recarga espera enquanto houver um campo em foco). Release sem PR de versão não recarrega ninguém: serve para mudança que o usuário não precisa receber na hora.

## Projeto novo a partir do boilerplate

Apague as entradas do boilerplate e deixe `## [Não lançado]` seguida de `## [x.y.z] - AAAA-MM-DD`, com a versão inicial do seu produto. Se ela não for a do `package.json`, rode `npm version x.y.z --no-git-tag-version` e atualize o `CONTEXT.md`, mantendo a linha "Versão do app". O deploy: [`replicate-deploy.md`](replicate-deploy.md).
