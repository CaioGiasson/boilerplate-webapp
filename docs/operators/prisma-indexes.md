# Índices do MongoDB

## Aplicar o schema

```bash
npm run prisma:push
```

Altera o banco: confira para onde o `DATABASE_URL` aponta. O comando cria as coleções e os índices de `prisma/models/`, **apaga os índices que não estão no schema**, menos os parciais, e no fim roda o `db:ensure-indexes`. Se ele falhar no meio, rode `npm run db:ensure-indexes`: os índices TTL já podem ter sido apagados. Em coleção grande, criar índice leva minutos e pesa no banco: prefira um horário de pouco uso.

Na VM, `./app.sh update` já faz os dois passos, mesmo quando o primeiro falha. O `rollback` também os refaz.

## Índices que o Prisma não declara

O Prisma não declara no MongoDB:

- **TTL** (`expireAfterSeconds`): o banco apaga o documento sozinho depois de um prazo;
- **parcial** (`partialFilterExpression`): vale só para parte dos documentos, como um único que ignora quem não tem o campo.

Eles ficam em `scripts/lib/extraIndexes.cjs`. O boilerplate não traz nenhum. Exemplo:

```js
const EXTRA_INDEXES = [
	{ collection: 'Coupon', name: 'Coupon_expiresAt_ttl', key: { expiresAt: 1 }, expireAfterSeconds: 0 },
	{
		collection: 'User',
		name: 'User_document_unique',
		key: { document: 1 },
		unique: true,
		partialFilterExpression: { document: { $type: 'string' } },
	},
]
```

`collection` é o nome da coleção no banco, igual ao do model. Não declare no schema outro índice com a mesma chave.

```bash
npm run db:ensure-indexes
```

- Só cria o que falta, e pode rodar quantas vezes quiser. Não apaga nem altera índice.
- Se um índice falha, os outros são criados mesmo assim, e o comando termina com erro e diz o que fazer.
- Tirar um índice da lista não o apaga do banco. O próximo `prisma:push` apaga o TTL; o parcial, só com `db.<coleção>.dropIndex('<nome>')`.
- Mudou as opções de um índice parcial? Apague o antigo antes, do mesmo jeito.
- O TTL não existe entre o `prisma:push` e a recriação. Quando ele volta, o que venceu nesse meio-tempo é apagado.
- Ao voltar de versão na VM, um índice único parcial da versão nova continua valendo para a antiga, e uma versão sem este comando fica sem os TTL.
- O TTL apaga direto no banco, sem passar pelo app: não serve para o que tem arquivo ou outro registro junto. Para isso existe o [`retention-purge`](retention.md).

## Conferir

No `mongosh`, `db.User.getIndexes()` lista os índices da coleção.

Veja também: [o que muda no Prisma com MongoDB](../guidelines/PRISMA_MONGODB.md).
