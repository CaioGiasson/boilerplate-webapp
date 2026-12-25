# Arquivos de contexto

Os `CONTEXT*.md` e o `AGENTS.md` são a memória do projeto para agentes de IA e para quem chega. Desatualizados, fazem o próximo agente decidir errado; grandes demais, não são lidos inteiros. Este guia vale para o boilerplate e para **todo projeto criado a partir dele**.

`tests/conventions/contextFiles.test.ts` confere o que dá para conferir por código: índice, tamanho, caminhos citados, inventário, models e variáveis de ambiente.

## O papel de cada arquivo

| Arquivo                   | Responde                                                 | Não entra                                                      |
| ------------------------- | -------------------------------------------------------- | -------------------------------------------------------------- |
| `AGENTS.md`               | Como se trabalha aqui: fluxo, comandos, proibições       | O que o produto faz                                            |
| `CONTEXT.md`              | O que o produto é, quem pode o quê, o que está desligado | Nome de função, props, detalhe de tela                         |
| `CONTEXT-ARCHITECTURE.md` | Camadas, bibliotecas, variáveis, rotas, mecanismos       | Regra de negócio, contrato campo a campo (`docs/openapi.yaml`) |
| `CONTEXT-CODE.md`         | O que já existe para reaproveitar, pelo nome             | Como cada função funciona por dentro                           |
| `CONTEXT-ENTITIES.md`     | Models, relações e regras que o schema não mostra        | Cópia do schema (campo se documenta no `///` do model)         |
| `CONTEXT-DS.md`           | Componentes, props e regras visuais                      | Regra de negócio da tela                                       |

Procedimento de operação fica em `docs/operators/`, e o porquê de uma decisão, em `docs/adr/`. O contexto resume em uma linha e aponta para lá.

## Como escrever

- **O que vale hoje.** Sem histórico, número de PR nem "agora", "em breve" ou "ainda não existe". O histórico está no Git e no `CHANGELOG.md`.
- **Cada fato em um lugar só.** Nos outros arquivos, um link.
- **O que o código não mostra sozinho:** a regra, o motivo, a armadilha. O que se descobre abrindo o arquivo só precisa do caminho.
- **Uma ideia por item**, com o nome do assunto no começo, para ser achada por busca.
- **Tabela só com células curtas.** O Prettier completa com espaços até a célula mais longa, e uma célula de 700 caracteres multiplica o arquivo. Texto longo vai em lista.
- **Nunca** segredo, dado pessoal, endereço de servidor ou credencial.

## Limites

| O quê                 | Limite         |
| --------------------- | -------------- |
| Cada `CONTEXT*.md`    | 20 KB          |
| `AGENTS.md`           | 16 KB          |
| Linha, em qualquer um | 800 caracteres |

O limite serve para obrigar a escolher, não para ser aumentado. Quando o teste acusar, nesta ordem:

1. **Corte** o que é histórico, repetido ou visível no código.
2. **Mova** o passo a passo para `docs/operators/` e a justificativa para `docs/adr/`, e deixe uma linha com o link.
3. **Divida por assunto**, não por tamanho: o módulo que cresceu ganha o próprio arquivo, como `CONTEXT-BILLING.md`, com regras, models e fluxos dele. Nada de `CONTEXT-2.md`.

Ao dividir, tire o assunto do arquivo antigo e ponha o novo no índice do `CONTEXT.md`, com uma linha que diga **quando** lê-lo.

O inventário pode ir junto. O teste soma as seções de mesmo título de todos os `CONTEXT*.md`, então mantenha os títulos e o formato:

- `## Repositories`: um item por repository, ``- **`Nome`**: `metodo`, `metodo` (observação)``. Nome entre crases fora dos parênteses conta como método.
- `## Services`: ``- **`Pasta/Arquivo`**: o que faz``, com o caminho dentro de `src/services` e sem o `.ts`.
- `## Use cases`: ``- **Assunto**: `useCase`, `useCase` (observação)``.
- `## Coleções`: tabela com o model entre crases na primeira coluna.

## Quando criar um arquivo novo

| Arquivo             | Crie quando                                                                                  | O que leva                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `CONTEXT-<ÁREA>.md` | Um módulo do domínio tem regras próprias que passam de uma tela de texto                     | Papéis, regras, estados, models e o que não fazer                                   |
| `CONTEXT-AI.md`     | O produto tem mais de uma função com IA, ou um prompt que alguém precisa entender para mudar | Funções, modelo e custo de cada uma, o que é enviado, limites, proteções e falhas   |
| `CONTEXT-BRAND.md`  | Existe marca definida: nome, logotipo, cores, voz                                            | Como escrever o nome, onde estão os arquivos, cores, tipografia, tom e o que evitar |

Não crie arquivo vazio "para depois": quem lê perde tempo, e ninguém preenche.

## Manter em dia

Na mesma PR da mudança:

1. Atualize o arquivo da área e a data do snapshot dele.
2. Procure o assunto nos outros (`grep`): texto que a entrega tornou falso também muda.
3. Tire do inventário o que foi removido ou renomeado.
4. Diga na seção **Arquivos de contexto** da PR quais mudaram e, dos que pareciam afetados, por que não mudaram.

Na review, contexto errado é **bloqueante**. Prefira editar a frase existente a acrescentar outra no fim: é o acréscimo que faz o arquivo inchar e se contradizer.

## Projeto novo, criado a partir do boilerplate

O contexto que vem junto descreve o boilerplate, não o seu produto. Depois do `npm run init-project` e da entrevista do [`INIT.md`](../../INIT.md), na primeira PR:

1. **`CONTEXT.md`**: troque "O que o produto é" (o `init-project` deixa ali um aviso) pelo seu produto, em um parágrafo: para quem é, que problema resolve, o que ele não faz.
2. **Papéis**: acrescente os do seu domínio e o que cada um pode fazer.
3. **O que saiu**: recurso removido sai de todos os `CONTEXT*.md`. O que ficou desligado continua na tabela de integrações.
4. **O que é do boilerplate e ficou**: não reescreva. Conta, sessão e segurança continuam valendo.
5. **Domínio**: comece no próprio `CONTEXT.md` e crie `CONTEXT-<ÁREA>.md` quando o módulo pedir.
6. **`AGENTS.md`**: troque o link do board e mantenha as regras. Acrescente as suas só se valem para toda tarefa.
7. Rode `npx jest tests/conventions/contextFiles.test.ts`.

A cada módulo novo do domínio, o arquivo de contexto nasce na mesma PR do código. Escrever depois custa mais e sai pela metade.

### Projeto que já existe

Se o projeto nasceu antes destas regras, a PR de adoção traz este guia, o teste e a regra `.cursor/rules/context-files.mdc`, e já corrige o que não tem exceção: índice, caminhos citados e inventário no formato [acima](#limites).

Tamanho e linha longa podem esperar. Registre em `OVERSIZED`, no teste, cada arquivo que passa do limite e o tamanho atual dele: ele só pode diminuir. Depois reduza um por PR, começando pelo mais lido, e tire da lista.
