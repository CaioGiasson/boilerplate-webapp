# Banco do deploy: MongoDB no mesmo compose, com Prisma. Carregado pelo app.sh, que só usa estas funções:
#   start_database             sobe o banco e espera
#   backup_database            escreve o backup na saída
#   check_backup <arquivo>     falha se o arquivo não é um backup inteiro
#   restore_database           lê o backup da entrada; o banco fica igual ao backup, sem o que foi criado depois
#   prepare_database [opção]   antes da troca, com a versão anterior no ar: dados e índices para a versão nova
#   finish_database            depois da troca, sem a versão anterior
#   last_breaking_migration    data da imagem e backup da última migração que renomeou ou apagou dados, ou nada
#   restore_indexes <slot>     refaz os índices de uma versão que voltou ou continuou no ar
# Projeto com outro banco troca o conteúdo delas; sem banco na máquina, `start_database` só faz `return 0`.

DATABASE_SERVICE=mongo1
# Variáveis do .env que as funções daqui e o compose usam.
DATABASE_REQUIRED=(MONGO_DATABASE MONGO_ROOT_PASSWORD)
# Código com que o `db:migrate --online` avisa que há mudança para fazer só com o app parado.
MIGRATION_NEEDS_STOPPED_APP=3

start_database() {
	start_service "$DATABASE_SERVICE"
}

# A senha vai por arquivo de configuração: na linha de comando ela apareceria na lista de processos.
mongo_tool() {
	docker compose exec -T "$DATABASE_SERVICE" bash -c \
		'exec "$0" --config <(printf "password: \"%s\"\n" "$MONGO_INITDB_ROOT_PASSWORD") --username "$MONGO_INITDB_ROOT_USERNAME" --authenticationDatabase admin --archive --gzip "$@"' "$@"
}

backup_database() {
	mongo_tool mongodump --quiet --db "$DATABASE_NAME"
}

# Roda um comando do mongosh no banco do app. O `=` importa: sem ele, uma senha que começa com hífen é lida como opção.
mongo_eval() {
	docker compose exec -T "$DATABASE_SERVICE" bash -c \
		'exec mongosh --quiet --username "$MONGO_INITDB_ROOT_USERNAME" --password="$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin "$0" --eval "$1"' \
		"$DATABASE_NAME" "$1" </dev/null
}

check_backup() {
	gzip -t "$1"
}

# O backup pode ter vindo de um banco com outro nome. O `--drop` só apaga as coleções que estão no arquivo: sem apagar o
# banco antes, sobrariam as criadas depois, como as que uma migração renomeou.
restore_database() {
	mongo_eval 'db.dropDatabase()' >/dev/null || return 1
	mongo_tool mongorestore --stopOnError --nsFrom='$db$.$collection$' --nsTo="$DATABASE_NAME.\$collection\$"
}

# O `db push` apaga os índices TTL por não estarem no schema, mesmo quando falha: o script os recria nos dois casos.
# Versão antiga pode não ter o script. Uso: sync_schema <slot>
sync_schema() {
	run_in_slot "$1" sh -c '
		status=0
		node_modules/.bin/prisma db push --skip-generate || status=1
		[ ! -f scripts/ensure-indexes.mjs ] || node scripts/ensure-indexes.mjs || status=1
		exit $status
	'
}

restore_indexes() {
	sync_schema "$1" || echo "AVISO: os índices da versão do slot $1 não foram refeitos. O motivo está acima." >&2
}

# Fica no próprio banco: restaurar um backup de antes da migração apaga também este registro.
record_breaking_migration() {
	mongo_eval "db.deploy_migrations.replaceOne({ _id: 'breaking' }, { image: '$1', backup: '$2' }, { upsert: true })" >/dev/null
}

last_breaking_migration() {
	mongo_eval "const last = db.deploy_migrations.findOne({ _id: 'breaking' }); if (last) print(last.image, last.backup)"
}

# Renomear ou apagar exige parar o app, e só acontece com --confirm-migration.
prepare_database() {
	local code=0 active state='a versão atual continua no ar'
	say 'Migração de dados (app no ar)'
	run_in_slot "$TARGET" npm run --silent db:migrate -- --online --confirm || code=$?
	if [ "$code" -eq "$MIGRATION_NEEDS_STOPPED_APP" ]; then
		active="$(other_slot "$TARGET")"
		if [ "${1:-}" != --confirm-migration ]; then
			trap - ERR
			[ -n "$(slot_container "$active")" ] || state='o app já estava PARADO e continua parado'
			die "nada foi mudado, e $state. Para aplicar as mudanças acima, com o app parado enquanto isso: ./app.sh update --confirm-migration"
		fi
		say 'Migração de dados (app parado)'
		trap deploy_failed INT TERM
		stop_slot "$active"
		# Antes de começar: pela metade, ela também já não serve à versão anterior.
		record_breaking_migration "$(image_created "$LOCAL_IMAGE:slot-$TARGET")" "$UPDATE_BACKUP"
		run_in_slot "$TARGET" npm run --silent db:migrate -- --confirm
	elif [ "$code" -ne 0 ]; then
		return "$code"
	fi
	say 'Coleções e índices'
	SCHEMA_CHANGED=1
	sync_schema "$TARGET"
}

# Preenche de novo, agora sem a versão anterior no ar: ela pode ter gravado algo depois da primeira passada.
finish_database() {
	local code=0 retry='./app.sh compose exec -T app npm run db:migrate -- --online --confirm'
	run_in_slot "$TARGET" npm run --silent db:migrate -- --online --confirm || code=$?
	[ "$code" -ne 0 ] || return 0
	[ "$code" -ne "$MIGRATION_NEEDS_STOPPED_APP" ] || retry='./app.sh update --confirm-migration'
	echo "AVISO: a versão nova está no ar, mas a segunda passada da migração não terminou. Rode: $retry" >&2
}
