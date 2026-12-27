# Migração do banco (`db:migrate`)

No MongoDB, o `prisma db push` cria coleções e índices, mas não muda documentos. Quando uma versão precisa preencher, renomear ou apagar dados, o passo entra em [`scripts/lib/dbMigration.cjs`](../../scripts/lib/dbMigration.cjs). O boilerplate não traz nenhum.

O `./app.sh update` roda a migração sozinho, depois do backup:

| Lista            | Para que serve                                          | Quando roda                                                        |
| ---------------- | ------------------------------------------------------- | ------------------------------------------------------------------ |
| `FILL_STEPS`     | Preencher o que falta, sem atrapalhar a versão anterior | Com o app no ar, e de novo quando o antigo sai                     |
| `BREAKING_STEPS` | Renomear, apagar ou trocar o significado de um valor    | Só com o app **parado**, com `./app.sh update --confirm-migration` |

Havendo algo a fazer em `BREAKING_STEPS`, o `update` lista as mudanças, não escreve nada e para, com a versão anterior no ar. A atualização automática nunca passa daí.

## Evitar a parada: duas releases

Trocar um nome no banco cabe em duas releases, sem parar o app:

1. A primeira lê os dois nomes e grava os dois, e um `FILL_STEPS` copia o antigo para o novo.
2. A segunda, publicada depois, usa só o novo. Remover o antigo pode esperar uma manutenção.

## Escrever um passo

```js
const fillNickname = async ({ runCommand, dryRun, log }) => {
	const query = { nickname: { $exists: false } }
	const { n } = await runCommand({ count: 'User', query })
	if (n === 0) return
	log(`User.nickname: ${n} a preencher`)
	if (dryRun) return
	await runCommand({ update: 'User', updates: [{ q: query, u: [{ $set: { nickname: '$name' } }], multi: true }] })
}
```

- **Idempotente:** roda em toda atualização. Sem nada a mudar, não loga nem escreve.
- Funciona em banco vazio e usa só dependências de produção.
- Em `FILL_STEPS`, a escrita acontece junto com o app: o filtro precisa conferir que o documento ainda está como foi lido.
- Passo antigo pode sair do arquivo quando todos os ambientes já passaram por ele.

## À mão

```bash
npm run db:migrate -- --dry-run             # só mostra
npm run db:migrate -- --online --confirm    # app no ar: só preenche; sai com 3 se algo exige o app parado
npm run db:migrate -- --confirm             # app PARADO, depois de um backup: tudo
```

Só precisa de `DATABASE_URL`. Se cair no meio, rode de novo. O `rollback` não desfaz a migração. Depois de um `--confirm-migration`, ele recusa as versões anteriores a ela e mostra o backup a restaurar. O registro disso fica no banco, na coleção `deploy_migrations`.
