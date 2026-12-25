# Prisma com MongoDB: o que muda

Comportamentos conferidos com Prisma 6.19 e MongoDB 7. Teste com mock não pega nenhum deles; o que dá para conferir no código está em `tests/conventions/mongoFilters.test.ts`.

## Filtro `null` não acha campo ausente

Um campo opcional pode estar com `null` ou nem existir no documento: é o caso de quem foi criado antes do campo, e também do `create` que não o informa. Na leitura, os dois viram `null`. No filtro, não:

| Filtro                        | `null` | Ausente | Outro valor |
| ----------------------------- | ------ | ------- | ----------- |
| `{ campo: null }`             | acha   | não     | não         |
| `{ campo: { isSet: false } }` | não    | acha    | não         |
| `{ campo: { not: null } }`    | não    | não     | acha        |
| `{ campo: { not: 'a' } }`     | acha   | não     | acha        |
| `{ campo: { notIn: ['a'] } }` | acha   | não     | acha        |

Para "sem valor", use os dois juntos:

```ts
where: {
	OR: [{ readAt: null }, { readAt: { isSet: false } }]
}
```

O teste acusa o `null` sem o par nos `where`, no que é tipado como `Prisma.…WhereInput` e nas constantes usadas neles. Ele não vê o filtro alterado depois de criado (`where.campo = null`), o guardado dentro de outro objeto (`FILTROS.ativo`) nem `NOT: { campo: { not: null } }`, que também deixa de fora o campo ausente.

Os casos de `not: 'a'` e `notIn` ele também não acusa: se o documento sem o campo deve entrar, acrescente `{ campo: { isSet: false } }` num `OR`.

## `groupBy`

- **Mais de um campo no `by`, e um deles ausente em algum documento:** a consulta cai com `PrismaClientRustPanicError`. O teste acusa campo opcional. Campo obrigatório que documentos antigos não têm dá o mesmo erro, e o teste não vê: faça o backfill antes.
- **`_sum` de um grupo sem nenhum valor** devolve `0`, não `null`. `_avg` e `_max` devolvem `null`.

Para agrupar por campo opcional, use `aggregateRaw` com `$ifNull`:

```ts
await prisma.aiLog.aggregateRaw({
	pipeline: [{ $group: { _id: { query: '$query', vendor: { $ifNull: ['$vendor', null] } }, total: { $sum: 1 } } }],
})
```

## Índice único

- **Campo opcional com `@unique`:** ausente e `null` contam como o mesmo valor, então o segundo documento sem o campo é recusado. Use um [índice parcial](../operators/prisma-indexes.md#índices-que-o-prisma-não-declara).
- **Violação dentro de uma transação:** o `P2002` cancela a transação inteira. Capturar o erro e continuar não adianta: a próxima consulta, ou o commit, falha com `P2028`. Trate o `P2002` fora da transação e, se o fluxo segue, abra outra (como em `completeGoogleRegistration.usecase.ts`).
- **Duas transações gravando o mesmo valor ao mesmo tempo:** a segunda recebe `P2034` (conflito de escrita), não `P2002`. `runInTransaction` a repete, e na repetição o valor já existe: aí vem o `P2002`, ou a sua consulta prévia o encontra.
- **Consultar antes de gravar não basta** para garantir a unicidade: quem garante é o índice.

## `$runCommandRaw`

`listIndexes` quebra com `Unknown tagged value` quando a coleção tem índice parcial com `$type`: o cliente confunde o operador com um tipo dele. Veja índices pelo `mongosh`.
