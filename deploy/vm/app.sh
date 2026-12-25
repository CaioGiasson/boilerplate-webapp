#!/usr/bin/env bash
# Opera o app numa VM que só tem Docker. Guia: docs/operators/vm.md
#
#   ./app.sh prepare <imagem> [nome]               cria o .env com senhas aleatórias (ex.: ghcr.io/voce/meu-app)
#   ./app.sh update [versão]                       baixa e sobe a versão (sem ela, a mais nova)
#   ./app.sh rollback                              volta para a versão anterior
#   ./app.sh blue-green on|off                    troca de versão sem interrupção (usa mais memória durante a troca)
#   ./app.sh backup [arquivo]                      copia o banco para backups/
#   ./app.sh restore <arquivo> [--confirm=<banco>] restaura o banco; sem --confirm só mostra o destino
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
# O .env e os backups têm senhas e dados pessoais.
umask 077
# No compose, variável do terminal vence o .env: sem isto, o script leria um valor e o compose usaria outro.
unset COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES APP_IMAGE APP_TAG SERVER_PORT
unset MONGO_DATABASE MONGO_ROOT_USERNAME MONGO_ROOT_PASSWORD

REQUIRED=(APP_IMAGE APP_BASE_URL SPACES_BUCKET SPACES_ACCESS_KEY_ID SPACES_SECRET_ACCESS_KEY EMAIL_FROM BREVO_API_KEY)

die() {
	echo "$*" >&2
	exit 1
}

env_value() {
	sed -n "s/^$1=//p" .env | tail -n 1 | sed 's/^"\(.*\)"$/\1/'
}

# Troca a linha, comentada ou não, e acrescenta no fim se ela não existe.
set_env() {
	if grep -q "^\(# \)\?$1=" .env; then
		sed -i "s|^\(# \)\?$1=.*|$1=\"$2\"|" .env
	else
		printf '%s="%s"\n' "$1" "$2" >>.env
	fi
}

# `compose <versão> ...`. Sem versão vale a do .env; antes do primeiro update não há nenhuma, e o banco não precisa.
compose() {
	local tag=${1:-$(env_value APP_TAG)}
	shift
	APP_TAG=${tag:-none} docker compose "$@"
}

random_secret() {
	head -c 36 /dev/urandom | base64 -w0 | tr '+/' '-_'
}

missing_variables() {
	local name
	for name in "${REQUIRED[@]}"; do
		[[ -n $(env_value "$name") ]] || echo "  $name"
	done
}

require_env() {
	[[ -f .env ]] || die 'Falta o .env. Comece por: ./app.sh prepare <imagem>'
	local missing
	missing=$(missing_variables)
	[[ -z $missing ]] || die "Preencha no .env:"$'\n'"$missing"
}

prepare() {
	docker compose version >/dev/null || die 'Instale o Docker com o plugin compose: https://docs.docker.com/engine/install/'
	if [[ -f .env ]]; then
		echo 'O .env já existe e foi mantido.'
	else
		local image=${1:-} name
		[[ $image =~ ^[a-z0-9./:_-]+/[a-z0-9._-]+$ ]] ||
			die 'Uso: ./app.sh prepare <imagem, em minúsculas e sem versão>, por exemplo ghcr.io/voce/meu-app'
		name=${2:-$(basename "$image" | tr -c 'a-z0-9\n' '-')}
		[[ $name =~ ^[a-z0-9][a-z0-9-]*$ ]] || die "Nome inválido: $name. Use letras minúsculas, dígitos e hífens."
		! docker volume inspect "${name}_mongo1_data" >/dev/null 2>&1 ||
			die "Já existe um banco \"$name\" nesta máquina. Recupere o .env dele ou escolha outro nome: ./app.sh prepare $image <nome>"
		cp .env.example .env
		set_env APP_IMAGE "$image"
		set_env COMPOSE_PROJECT_NAME "$name"
		set_env MONGO_DATABASE "$name"
		set_env MONGO_ROOT_PASSWORD "$(random_secret)"
		set_env JWT_SECRET "$(random_secret)"
		set_env ENVIRONMENT prod
		set_env EMAIL_PROVIDER brevo
		set_env APP_BASE_URL ''
		set_env SPACES_BUCKET ''
		set_env EMAIL_FROM ''
		set_env BREVO_API_KEY ''
		# Quem monta a URL do banco é o compose.yaml, e o banco não tem porta fora dele.
		sed -i '/^DATABASE_URL=/d; /^MONGO_PORT=/d' .env
		echo 'Criado: .env, com senhas aleatórias. Guarde uma cópia dele fora desta máquina.'
	fi
	local missing
	missing=$(missing_variables)
	[[ -z $missing ]] || printf 'Preencha no .env:\n%s\n' "$missing"
	echo 'Depois: ./app.sh update'
}

is_blue_green() {
	[[ $(env_value COMPOSE_FILE) == *compose.blue-green.yaml* ]]
}

start_app() {
	if is_blue_green; then
		start_slot "$1"
	elif ! compose "$1" up -d --wait --wait-timeout 180 app; then
		compose "$1" logs --no-color --tail 40 app >&2 || true
		return 1
	fi
}

# O container que recebe as visitas, pelo nome que está no slot.conf.
active_slot() {
	[[ ! -f proxy/slot.conf ]] || sed -n 's/.*default \(.*\);.*/\1/p' proxy/slot.conf
}

# Grava ao lado e troca de uma vez. O nginx do container pode rodar com outro usuário, e aqui não há segredo.
write_slot() {
	printf 'map "" $app_slot { default %s; }\n' "$1" >proxy/slot.tmp &&
		chmod 644 proxy/slot.tmp &&
		mv -f proxy/slot.tmp proxy/slot.conf
}

proxy_is_running() {
	[[ -n $(compose '' ps -q --status running proxy) ]]
}

# Todos os containers do app, inclusive o que está caindo e reiniciando.
slots() {
	compose '' ps -a --format '{{.Name}}' app
}

# O nginx termina o que já começou com o container antigo; só depois ele pode parar.
reload_proxy() {
	compose '' exec -T proxy nginx -s reload || return 1
	local attempt processes
	for attempt in {1..30}; do
		sleep 1
		processes=$(compose '' exec -T proxy ps) || continue
		[[ $processes == *'worker process is shutting down'* ]] || break
	done
	compose '' exec -T proxy wget -q -O /dev/null http://127.0.0.1/api/ping
}

wait_healthy() {
	local attempt state
	for attempt in {1..90}; do
		state=$(docker inspect "$1" --format '{{.State.Health.Status}} {{.RestartCount}}') || return 1
		[[ $state != healthy* ]] || return 0
		# Reiniciou sozinho: o processo está caindo, e esperar não resolve.
		[[ ${state##* } == 0 ]] || return 1
		sleep 2
	done
	return 1
}

remove_slots() {
	local name
	for name in "$@"; do
		docker stop "$name" >/dev/null && docker rm "$name" >/dev/null || return 1
	done
}

# Sobe a versão ao lado da que está no ar, e só troca quando ela responde. Uma falha antes disso não muda nada.
# Quem chama usa `if` ou `||`, e aí o `set -e` não vale: cada passo confere o próprio resultado.
start_slot() {
	local tag=$1 active slot
	local -a old
	active=$(active_slot) || return 1
	# Baixado antes de mexer no app: ao ligar, a porta fica sem dono até o nginx subir.
	compose "$tag" pull -q --policy missing proxy || return 1
	compose "$tag" rm -f app >/dev/null || return 1
	# Uma troca interrompida pode ter deixado um container a mais, ou o slot.conf escrito e ainda não lido.
	if proxy_is_running && slots | grep -qxF "$active"; then
		reload_proxy || return 1
		mapfile -t old < <(slots | grep -vxF "$active")
		remove_slots "${old[@]}" || return 1
	fi

	mapfile -t old < <(slots)
	compose "$tag" up -d --no-deps --no-recreate --scale app=$((${#old[@]} + 1)) app || return 1
	slot=$(slots | grep -vxF -f <(printf '%s\n' "${old[@]}" '-')) || return 1
	if ! wait_healthy "$slot"; then
		docker logs --tail 40 "$slot" >&2 || true
		docker rm -f "$slot" >/dev/null
		return 1
	fi

	if proxy_is_running; then
		if ! write_slot "$slot" || ! reload_proxy; then
			[[ -z $active ]] || { write_slot "$active" && reload_proxy; } || true
			docker rm -f "$slot" >/dev/null
			return 1
		fi
		remove_slots "${old[@]}"
	else
		if ! write_slot "$slot" || ! compose "$tag" run --rm --no-deps -T proxy nginx -t; then
			docker rm -f "$slot" >/dev/null
			return 1
		fi
		# A porta ainda é do container antigo.
		remove_slots "${old[@]}" && compose "$tag" up -d --no-deps --wait --wait-timeout 60 proxy
	fi
}

start_database() {
	compose "${1:-}" up -d --wait --wait-timeout 180 mongo1
}

# O `db push` apaga os índices TTL por não estarem no schema, mesmo quando falha: o script os recria nos dois casos.
# Versão antiga pode não ter o script.
sync_schema() {
	compose "$1" run --rm --no-deps -T app sh -c '
		status=0
		node_modules/.bin/prisma db push --skip-generate || status=1
		[ ! -f scripts/ensure-indexes.mjs ] || node scripts/ensure-indexes.mjs || status=1
		exit $status
	'
}

# Ao voltar de versão o app vem primeiro. Os índices que a versão nova tirou voltam em seguida, se os dados deixarem.
start_previous() {
	start_app "$1" || die "A versão $1 não subiu. Veja: docker compose logs app"
	restore_indexes "$1"
}

restore_indexes() {
	sync_schema "$1" || echo "Aviso: os índices da versão $1 não foram refeitos. O motivo está acima." >&2
}

# Guarda no disco só a versão no ar e a anterior.
remove_old_images() {
	local image=$1 tag
	docker image ls "$image" --format '{{.Tag}}' | while read -r tag; do
		[[ $tag == "$(env_value APP_TAG)" || $tag == "$(env_value APP_PREVIOUS_TAG)" ]] ||
			docker image rm "$image:$tag" >/dev/null || true
	done
}

switch_to() {
	local tag=$1 current active
	current=$(env_value APP_TAG)
	active=$(active_slot)
	if ! start_app "$tag"; then
		[[ -n $current && $current != "$tag" ]] || die "A versão $tag não ficou saudável."
		echo "A versão $tag não ficou saudável. Voltando para $current..." >&2
		# No blue/green, a que estava no ar continua, a menos que o nginx tenha caído.
		if is_blue_green && [[ -n $active && $(active_slot) == "$active" ]] && proxy_is_running; then
			restore_indexes "$current"
		else
			start_previous "$current"
		fi
		die "No ar: $current. A versão $tag falhou; o motivo está no log acima."
	fi
	if [[ $current != "$tag" ]]; then
		set_env APP_PREVIOUS_TAG "$current"
		set_env APP_TAG "$tag"
	fi
	echo "No ar: $tag"
}

update() {
	require_env
	local tag=${1:-latest} image
	image=$(env_value APP_IMAGE)
	[[ $tag =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]*$ ]] || die "Versão inválida: $tag"
	if [[ $tag == latest ]]; then
		docker pull "$image:latest"
		# `latest` muda de conteúdo: para poder voltar, o que fica no .env é o commit.
		tag=$(docker image inspect "$image:latest" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
		[[ -n $tag ]] || die "A imagem não diz de que commit veio. Informe a versão: ./app.sh update <versão>"
		docker tag "$image:latest" "$image:$tag"
	elif ! docker image inspect "$image:$tag" >/dev/null 2>&1; then
		docker pull "$image:$tag"
	fi

	start_database "$tag"
	echo 'Criando coleções e índices...'
	sync_schema "$tag" || die 'O banco não aceitou o schema da versão nova; o motivo está acima. O app não foi trocado.'
	switch_to "$tag"
	remove_old_images "$image"
}

rollback() {
	require_env
	local tag image
	tag=$(env_value APP_PREVIOUS_TAG)
	image=$(env_value APP_IMAGE)
	[[ -n $tag ]] || die 'Não há versão anterior registrada.'
	docker image inspect "$image:$tag" >/dev/null 2>&1 || docker pull "$image:$tag"
	start_previous "$tag"
	set_env APP_PREVIOUS_TAG "$(env_value APP_TAG)"
	set_env APP_TAG "$tag"
	echo "No ar: $tag"
}

# Volta ao container único. Não depende do overlay, que pode ter sumido da pasta.
disable_blue_green() {
	local base=${1:-} name
	if [[ -n $base ]]; then
		set_env COMPOSE_FILE "$base"
	else
		sed -i '/^COMPOSE_FILE=/d' .env
	fi
	for name in $(docker ps -aq --filter "label=com.docker.compose.project=$(env_value COMPOSE_PROJECT_NAME)" \
		--filter label=com.docker.compose.service=proxy); do
		docker rm -f "$name" >/dev/null
	done
	rm -f proxy/slot.conf
}

blue-green() {
	require_env
	local overlay=compose.blue-green.yaml tag files base
	tag=$(env_value APP_TAG)
	files=$(env_value COMPOSE_FILE)
	case ${1:-} in
	on)
		! is_blue_green || die 'Já está ligado.'
		[[ -f $overlay && -f proxy/app.conf && -w proxy ]] ||
			die "Faltam arquivos nesta pasta ($overlay e proxy/). Copie de novo os da imagem: docs/operators/vm.md"
		base=${files:-compose.yaml}
		[[ -n $files || ! -f compose.override.yaml ]] || base=$base:compose.override.yaml
		set_env COMPOSE_FILE "$base:$overlay"
		if ! compose '' config -q || { [[ -n $tag ]] && ! start_app "$tag"; }; then
			echo 'Não deu para ligar; o motivo está acima. Voltando ao container único...' >&2
			disable_blue_green "$files"
			[[ -z $tag ]] || start_app "$tag" || die 'O app não ficou saudável. Veja: docker compose logs app'
			die 'Nada mudou: a troca sem interrupção segue desligada.'
		fi
		echo 'Ligado: as próximas trocas de versão não interrompem o app.'
		;;
	off)
		is_blue_green || die 'Já está desligado.'
		base=${files%":$overlay"}
		[[ $base != compose.yaml && $base != compose.yaml:compose.override.yaml ]] || base=''
		disable_blue_green "$base"
		compose '' rm -sf app
		[[ -z $tag ]] || start_app "$tag" || die 'O app não ficou saudável. Veja: docker compose logs app'
		echo 'Desligado.'
		;;
	*) die 'Uso: ./app.sh blue-green on|off' ;;
	esac
}

# A senha vai por arquivo de configuração: na linha de comando ela apareceria na lista de processos.
mongo_tool() {
	compose '' exec -T mongo1 bash -c \
		'exec "$0" --config <(printf "password: \"%s\"\n" "$MONGO_INITDB_ROOT_PASSWORD") --username "$MONGO_INITDB_ROOT_USERNAME" --authenticationDatabase admin --archive --gzip "$@"' "$@"
}

backup() {
	require_env
	local database file
	database=$(env_value MONGO_DATABASE)
	file=${1:-backups/$database-$(date -u +%Y-%m-%dT%H-%M-%S).archive.gz}
	[[ ! -e $file ]] || die "Já existe: $file"
	mkdir -p "$(dirname "$file")"
	# Só ganha o nome final se terminar: um backup pela metade não pode parecer bom.
	if ! mongo_tool mongodump --db "$database" >"$file.partial"; then
		rm -f "$file.partial"
		die 'O backup não terminou.'
	fi
	mv "$file.partial" "$file"
	echo "Backup pronto: $file ($(du -h "$file" | cut -f1))"
}

restore() {
	require_env
	local file=${1:-} confirm=${2:-} database
	[[ -f $file ]] || die 'Uso: ./app.sh restore <arquivo> [--confirm=<banco>]'
	database=$(env_value MONGO_DATABASE)
	if [[ $confirm != "--confirm=$database" ]]; then
		echo "Destino: banco \"$database\". As coleções do arquivo substituem as que estão nele, e o app para."
		echo "Nada foi alterado. Para restaurar, repita com --confirm=$database"
		[[ -z $confirm ]] || exit 1
		return
	fi
	compose '' stop app
	start_database
	backup "backups/antes-de-restaurar-$(date -u +%Y-%m-%dT%H-%M-%S).archive.gz"
	# O backup pode ter vindo de um banco com outro nome.
	mongo_tool mongorestore --drop --stopOnError --nsFrom='$db$.$collection$' --nsTo="$database.\$collection\$" <"$file" ||
		die 'A restauração parou no meio, e o banco está incompleto. O app segue parado. Rode de novo.'
	echo 'Banco restaurado. O app segue parado: siga "Depois de restaurar" em docs/operators/vm.md e abra o app com'
	echo "  ./app.sh update $(env_value APP_TAG)"
}

command=${1:-}
case $command in
prepare | update | rollback | blue-green | backup | restore)
	shift
	"$command" "$@"
	;;
*)
	sed -n '2,/^set /{/^set /d; s/^# \{0,1\}//p}' app.sh
	[[ -z $command || $command == help ]] || exit 1
	;;
esac
