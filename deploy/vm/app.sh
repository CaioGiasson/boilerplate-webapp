#!/usr/bin/env bash
# Opera o app numa máquina que só tem Docker e nginx. Vem dentro da imagem. Guia: docs/operators/vm.md
#
#   ./app.sh prepare <imagem> [nome]               cria o .env com senhas aleatórias (ex.: ghcr.io/voce/meu-app)
#   ./app.sh update                                instala a última release: sobe ao lado da atual, testa e troca
#   ./app.sh update --confirm-migration            idem, parando o app para renomear ou apagar dados do banco
#   ./app.sh rollback [v12]                        volta para a versão anterior, ou para a release desse número
#   ./app.sh auto-update install|pause|resume|status   a máquina instala sozinha cada release
#   ./app.sh status                                versões, containers e testes das dependências
#   ./app.sh site http|https                       instala o site no nginx, antes e depois do certificado
#   ./app.sh setup-proxy                           uma vez, se o app já estava no ar com outro site no nginx
#   ./app.sh backup [arquivo]                      copia o banco para backups/
#   ./app.sh restore <arquivo> [--confirm=<banco>] restaura o banco; sem --confirm só mostra o destino
#   ./app.sh compose ...                           docker compose, com `app` no lugar do slot em uso (logs -f app)
# -E: a trava de erro da atualização vale também dentro das funções que ela chama.
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"
# O .env e os backups têm senhas e dados pessoais.
umask 077
# No compose, variável do terminal vence o .env: sem isto, o script leria um valor e o compose usaria outro.
unset COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES APP_IMAGE SERVER_PORT SLOT_B_PORT
unset MONGO_DATABASE MONGO_ROOT_USERNAME MONGO_ROOT_PASSWORD

NGINX_DIR="${NGINX_DIR:-/etc/nginx}"
SYSTEMD_DIR=/etc/systemd/system
# Onde os arquivos desta pasta estão na imagem.
IMAGE_BUNDLE=/app/deploy/vm
# Variáveis do .env que estes scripts usam em qualquer projeto. As do banco estão no database.sh, e as do app, no project.sh.
DEPLOY_REQUIRED=(APP_IMAGE COMPOSE_PROJECT_NAME APP_BASE_URL)
# Serviços do compose: `app-a` e `app-b`.
SLOT_SERVICE=app
# O `update` em andamento já mexeu nos índices?
SCHEMA_CHANGED=''
UPDATE_BACKUP=''

say() { printf '\n==> %s\n' "$*"; }
die() {
	printf 'ERRO: %s\n' "$*" >&2
	exit 1
}

env_value() {
	[ -f .env ] || return 0
	sed -n "s/^$1=//p" .env | tail -n 1 | sed -E "s/[[:space:]]+\$//; s/^\"(.*)\"\$/\1/; s/^'(.*)'\$/\1/"
}

# Troca a linha, comentada ou não, e acrescenta no fim se ela não existe.
set_env() {
	if grep -q "^\(# \)\?$1=" .env; then
		sed -i "s|^\(# \)\?$1=.*|$1=\"$2\"|" .env
	else
		printf '%s="%s"\n' "$1" "$2" >>.env
	fi
}

# Os nomes e as portas saem do .env: os scripts são iguais em todos os projetos.
load_names() {
	DEPLOY_NAME="$(env_value COMPOSE_PROJECT_NAME)"
	IMAGE="$(env_value APP_IMAGE)"
	LOCAL_IMAGE="$DEPLOY_NAME-app"
	DATABASE_NAME="$(env_value MONGO_DATABASE)"
	SLOT_A_PORT="$(env_value SERVER_PORT)"
	SLOT_A_PORT="${SLOT_A_PORT:-3000}"
	SLOT_B_PORT="$(env_value SLOT_B_PORT)"
	UPSTREAM_NAME="${DEPLOY_NAME//-/_}_app"
	UPSTREAM_FILE="$NGINX_DIR/upstreams/$DEPLOY_NAME.conf"
	PUBLIC_URL="${DEPLOY_PUBLIC_URL:-$(env_value APP_BASE_URL)}"
	# Com a barra, os endereços sairiam com duas, e o app responde a eles com um redirecionamento.
	PUBLIC_URL="${PUBLIC_URL%/}"
	SUDOERS_FILE="/etc/sudoers.d/$DEPLOY_NAME-deploy"
	AUTO_UNIT="$DEPLOY_NAME-auto-update"
}

load_names
# shellcheck source=deploy/vm/project.sh
. "$ROOT/project.sh"
# shellcheck source=deploy/vm/blue-green.sh
. "$ROOT/blue-green.sh"
# shellcheck source=deploy/vm/auto-update.sh
. "$ROOT/auto-update.sh"
# shellcheck source=deploy/vm/database.sh
. "$ROOT/database.sh"

random_secret() {
	head -c 36 /dev/urandom | base64 -w0 | tr '+/' '-_'
}

# Uso: missing_variables <nome>...
missing_variables() {
	local name
	for name in "$@"; do
		[ -n "$(env_value "$name")" ] || echo "  $name"
	done
}

# O que todo comando usa. A lista REQUIRED, do projeto, só é cobrada para instalar uma versão: ela muda junto com a
# imagem, e uma variável nova não pode parar o backup, o rollback nem o timer de quem segue na versão anterior.
require_env() {
	[ -f .env ] || die 'falta o .env. Comece por: ./app.sh prepare <imagem>'
	[ -z "$(missing_variables "${DEPLOY_REQUIRED[@]}" "${DATABASE_REQUIRED[@]}")" ] || require_app_variables
	[[ "$(env_value COMPOSE_FILE)" != *compose.blue-green.yaml* ]] ||
		die 'o .env ainda usa a troca sem interrupção antiga. Siga "Quem usava a versão anterior do app.sh" em docs/operators/vm.md'
	if [ -z "$SLOT_B_PORT" ]; then
		SLOT_B_PORT=$((SLOT_A_PORT + 1))
		set_env SLOT_B_PORT "$SLOT_B_PORT"
	fi
}

require_app_variables() {
	local missing
	missing="$(missing_variables "${DEPLOY_REQUIRED[@]}" "${DATABASE_REQUIRED[@]}" "${REQUIRED[@]}")"
	[ -z "$missing" ] || die "preencha no .env:"$'\n'"$missing"
}

# Duas portas por projeto, tiradas do nome: projetos diferentes na mesma máquina quase nunca coincidem.
default_port() {
	local sum
	sum="$(printf '%s' "$1" | cksum)"
	echo $((3200 + ${sum%% *} % 400 * 2))
}

cmd_prepare() {
	docker compose version >/dev/null || die 'instale o Docker com o plugin compose: https://docs.docker.com/engine/install/'
	if [ -f .env ]; then
		echo 'O .env já existe e foi mantido.'
	else
		local image="${1:-}" name port
		[[ "$image" =~ ^[a-z0-9./:_-]+/[a-z0-9._-]+$ ]] ||
			die 'uso: ./app.sh prepare <imagem, em minúsculas e sem versão>, por exemplo ghcr.io/voce/meu-app'
		name="${2:-$(basename "$image" | tr -c 'a-z0-9\n' '-')}"
		[[ "$name" =~ ^[a-z0-9][a-z0-9-]*$ ]] || die "nome inválido: $name. Use letras minúsculas, dígitos e hífens."
		! docker volume inspect "${name}_mongo1_data" >/dev/null 2>&1 ||
			die "já existe um banco \"$name\" nesta máquina. Recupere o .env dele ou escolha outro nome: ./app.sh prepare $image <nome>"
		port="$(default_port "$name")"
		cp .env.example .env
		set_env APP_IMAGE "$image"
		set_env COMPOSE_PROJECT_NAME "$name"
		set_env MONGO_DATABASE "$name"
		set_env MONGO_ROOT_PASSWORD "$(random_secret)"
		set_env JWT_SECRET "$(random_secret)"
		set_env SERVER_PORT "$port"
		set_env SLOT_B_PORT "$((port + 1))"
		set_env ENVIRONMENT prod
		set_env EMAIL_PROVIDER brevo
		set_env APP_BASE_URL ''
		set_env SPACES_BUCKET ''
		set_env EMAIL_FROM ''
		set_env BREVO_API_KEY ''
		set_env GOOGLE_OAUTH_REDIRECT_URI ''
		# Quem monta a URL do banco é o compose.yaml, e o banco não tem porta fora dele.
		sed -i '/^DATABASE_URL=/d; /^MONGO_PORT=/d' .env
		echo "Criado: .env, com senhas aleatórias e as portas $port e $((port + 1)). Guarde uma cópia dele fora desta máquina."
	fi
	local missing
	missing="$(missing_variables "${DEPLOY_REQUIRED[@]}" "${DATABASE_REQUIRED[@]}" "${REQUIRED[@]}")"
	[ -z "$missing" ] || printf 'Preencha no .env:\n%s\n' "$missing"
	echo 'Depois: ./app.sh update'
}

check_update_options() {
	case "${1:-}" in
	'' | --confirm-migration) ;;
	*) die "opção desconhecida: $1 (só existe --confirm-migration). Para uma versão escolhida: ./app.sh rollback v12" ;;
	esac
}

cmd_update() {
	check_update_options "$@"
	lock_deploy
	if [ -z "${DEPLOY_SKIP_PULL:-}" ]; then
		say 'Baixando a última release'
		docker pull -q "$IMAGE:latest"
	fi
	# O compose e estes scripts vêm da imagem nova; quem aplica é a versão nova deles.
	docker run --rm --entrypoint tar "$IMAGE:latest" -C "$IMAGE_BUNDLE" -cf - . |
		tar -C "$ROOT" --no-same-owner --no-overwrite-dir -xf -
	exec bash "$ROOT/app.sh" apply-update "$@"
}

cmd_apply_update() {
	check_update_options "$@"
	lock_deploy
	mark_latest_as_tried
	check_can_deploy

	say 'Banco'
	start_database
	UPDATE_BACKUP="backups/update-$(date -u +%Y-%m-%dT%H-%M-%S).archive.gz"
	cmd_backup "$UPDATE_BACKUP"

	trap deploy_failed ERR
	prepare_target "$IMAGE:latest"
	prepare_database "${1:-}"
	launch_target
	trap - ERR
	finish_database

	find backups -maxdepth 1 -name 'update-*.archive.gz' | sort -r | tail -n "+$((KEEP_UPDATE_BACKUPS + 1))" | xargs -r rm -f --
	remove_old_images
	# O `status` não deve acusar uma falha antiga do timer. Se foi ele que chamou, ele escreve de novo.
	rm -f "${ROOT:?}/auto-update.last" "${ROOT:?}/auto-update.problem"
	say "No ar: $(slot_revision "$TARGET") (slot $TARGET)"
}

# Só as imagens deste projeto que ficaram sem nenhuma tag.
remove_old_images() {
	local source
	source="$(docker image inspect -f '{{ index .Config.Labels "org.opencontainers.image.source" }}' "$IMAGE:latest")"
	[ -z "$source" ] || docker image prune -f --filter "label=org.opencontainers.image.source=$source" >/dev/null
}

# Diz como ficou o site depois de uma troca que falhou ou foi interrompida, e encerra.
deploy_failed() {
	trap - ERR
	trap '' INT TERM
	local active id=''
	active="$(active_slot)"
	[ -z "$active" ] || id="$(slot_container "$active" -a)"
	{
		if [ -n "$active" ] && [ -n "$(slot_container "$active")" ]; then
			[ -z "$SCHEMA_CHANGED" ] || is_old_app "$id" || restore_indexes "$active"
			printf '\nA TROCA DE VERSÃO FALHOU. O site continua no ar, com a versão %s (slot %s). Corrija o erro acima e repita o comando.\n' "$(slot_revision "$active")" "$active"
		else
			printf '\nA TROCA DE VERSÃO FALHOU, e o app está PARADO.\n'
			[ -z "$UPDATE_BACKUP" ] || printf '1. Voltar o banco:     ./app.sh restore %s --confirm=%s   (perde o que foi gravado depois deste backup)\n' "$UPDATE_BACKUP" "$DATABASE_NAME"
			[ -z "$id" ] || printf '2. Religar a versão %s:  docker start %s\n' "$(slot_revision "$active")" "$id"
		fi
		if [ -n "$TARGET" ] && [ "$TARGET" != "$active" ]; then
			printf 'Logs da versão nova, se ela chegou a subir: ./app.sh compose logs --tail=100 %s\n' "$SLOT_SERVICE-$TARGET"
		fi
	} >&2
	exit 1
}

image_created() {
	date -d "$(docker image inspect -f '{{ .Created }}' "$1")" +%s%N
}

# Uma versão anterior à migração que renomeou ou apagou dados subiria sem erro, e não acharia o que mudou de nome.
check_can_roll_back_to() {
	local migration migrated_at backup
	migration="$(last_breaking_migration)" || die 'não consegui ler no banco se houve migração. Nada foi mudado.'
	[ -n "$migration" ] || return 0
	read -r migrated_at backup <<<"$migration"
	[ "$(image_created "$1")" -lt "$migrated_at" ] || return 0
	die "essa versão é anterior à última migração que renomeou ou apagou dados, e não funcionaria com o banco atual. Nada foi mudado. Para voltar a ela, restaure antes o backup feito logo antes da migração, perdendo o que foi gravado depois:
  ./app.sh restore $backup --confirm=$DATABASE_NAME
  e repita o rollback"
}

cmd_rollback() {
	local version="${1:-}" image="$LOCAL_IMAGE:previous"
	lock_deploy
	if [ -n "$version" ]; then
		if [[ "$version" =~ ^v?([1-9][0-9]{0,5})$ ]]; then
			version="v${BASH_REMATCH[1]}"
		elif ! [[ "$version" =~ ^[0-9a-f]{40}$ ]]; then
			die 'informe o número da release (v12) ou o SHA completo (40 caracteres) de um commit já publicado'
		fi
		image="$IMAGE:$version"
		[ -n "${DEPLOY_SKIP_PULL:-}" ] || docker pull -q "$image"
	fi
	docker image inspect "$image" >/dev/null 2>&1 || die 'não há versão anterior guardada nesta máquina. Informe a release: ./app.sh rollback v12'
	check_can_deploy
	start_database
	check_can_roll_back_to "$image"
	DEPLOY_KIND=rollback
	prepare_target "$image"
	launch_target || deploy_failed
	# O app vem primeiro. Os índices que a versão retirada tirou voltam em seguida, se os dados deixarem.
	restore_indexes "$TARGET"
	say "No ar: $(slot_revision "$TARGET") (slot $TARGET)"
}

cmd_status() {
	local active slot state
	active="$(active_slot)"
	for slot in a b; do
		state=parado
		[ -z "$(slot_container "$slot")" ] || state='rodando, sem visitas (sobrou de um deploy?)'
		[ "$slot" != "$active" ] || [ "$state" = parado ] || state='no ar'
		[ "$slot" != "$active" ] || [ "$state" != parado ] || state='PARADO, e é o que recebe as visitas'
		echo "Slot $slot: $state $(slot_revision "$slot")"
	done
	echo "Volta com rollback: $(describe_image "$LOCAL_IMAGE:previous")"
	proxy_uses_upstream_file || echo 'O nginx ainda não usa os slots: ./app.sh site https ou, se o site já existia, ./app.sh setup-proxy'
	auto_update_status
	docker compose ps
	[ -z "$active" ] || [ -z "$(slot_container "$active")" ] ||
		docker exec "$(slot_container "$active")" npm run --silent healthcheck || true
}

# O site do nginx, tirado do modelo. `http` serve só para emitir o certificado; `https` é o final e pode ser repetido.
cmd_site() {
	local mode="${1:-}" domain="${PUBLIC_URL#*://}" acme="${ACME_DIR:-/var/www}/$DEPLOY_NAME-acme" site enabled backup content
	case "$mode" in http | https) ;; *) die 'uso: ./app.sh site http|https' ;; esac
	site="$NGINX_DIR/sites-available/$domain"
	enabled="$NGINX_DIR/sites-enabled/$domain"
	if [ "$mode" = http ]; then
		[ ! -e "$site" ] || die "já existe: $site. Nada foi alterado."
	else
		[ -f "$UPSTREAM_FILE" ] || die 'rode antes: ./app.sh update'
	fi
	content="$(sed -e "s|app\.example\.com|$domain|g" -e "s|/etc/nginx/upstreams/my-app\.conf|$UPSTREAM_FILE|" \
		-e "s|my_app_app|$UPSTREAM_NAME|" -e "s|/var/www/my-app-acme|$acme|" nginx.conf.example)"
	# Sem o certificado, o nginx recusa o segundo bloco; sem o primeiro update, o upstream não existe.
	[ "$mode" = https ] || content="$(awk '/^include /{ next } { print } /^}/ { exit }' <<<"$content")"
	backup="$(mktemp)"
	[ ! -e "$site" ] || as_root cat "$site" >"$backup"
	as_root install -d -m 755 "$acme"
	write_as_root "$site" <<<"$content"
	[ -e "$enabled" ] || as_root ln -s "$site" "$enabled"
	if reload_proxy; then
		rm -f "$backup"
		echo "No nginx: $site"
		[ "$mode" = https ] || echo "Emita o certificado: sudo certbot certonly --webroot -w $acme -d $domain --deploy-hook 'systemctl reload nginx'. Depois: ./app.sh site https"
		return 0
	fi
	if [ -s "$backup" ]; then write_as_root "$site" <"$backup"; else as_root rm -f "$enabled" "$site"; fi
	rm -f "$backup"
	reload_proxy || true
	die 'o nginx não aceitou o site; o motivo está acima. Voltei ao que havia antes.'
}

cmd_backup() {
	local file="${1:-backups/$DATABASE_NAME-$(date -u +%Y-%m-%dT%H-%M-%S).archive.gz}"
	[ ! -e "$file" ] || die "já existe: $file"
	mkdir -p "$(dirname "$file")"
	# Só ganha o nome final se terminar: um backup pela metade não pode parecer bom.
	if ! backup_database >"$file.partial"; then
		rm -f "$file.partial"
		die 'o backup não terminou.'
	fi
	mv "$file.partial" "$file"
	echo "Backup pronto: $file ($(du -h "$file" | cut -f1))"
}

cmd_restore() {
	local file="${1:-}" confirm="${2:-}"
	[ -f "$file" ] || die 'uso: ./app.sh restore <arquivo> [--confirm=<banco>]'
	if [ "$confirm" != "--confirm=$DATABASE_NAME" ]; then
		echo "Destino: banco \"$DATABASE_NAME\". Ele fica igual ao do arquivo: o que foi criado ou gravado depois se perde. O app para."
		echo "Nada foi alterado. Para restaurar, repita com --confirm=$DATABASE_NAME"
		[ -z "$confirm" ] || exit 1
		return
	fi
	check_backup "$file" || die "$file está corrompido ou incompleto. Nada foi mudado."
	lock_deploy
	# Uma release publicada agora subiria sozinha sobre o banco restaurado.
	[ ! -e "$SYSTEMD_DIR/$AUTO_UNIT.timer" ] || auto_update_pause
	start_database
	stop_slot a
	stop_slot b
	cmd_backup "backups/antes-de-restaurar-$(date -u +%Y-%m-%dT%H-%M-%S).archive.gz"
	restore_database <"$file" || die 'a restauração parou no meio, e o banco está incompleto. O app segue parado. Rode de novo.'
	echo 'Banco restaurado. O app está parado: siga "Depois de restaurar" em docs/operators/vm.md. Para abrir:'
	echo '  a mesma versão de antes:  ./app.sh compose start app'
	echo '  a última release:         ./app.sh update'
}

# Até a primeira troca, o app de antes dos slots está no ar e já não existe no compose: o comando vai direto ao container.
# Volta sem fazer nada se o comando não é sobre o app.
compose_old_app() {
	local id=$1 command=${2:-} options=() argument
	shift 2 || return 0
	while [ "$#" -gt 0 ] && [ "$1" != "$SLOT_SERVICE" ]; do
		argument=$1
		shift
		# O `docker exec` já não usa terminal sem pedir, e não conhece esta opção.
		[ "$argument" = -T ] || options+=("$argument")
	done
	[ "$#" -gt 0 ] || return 0
	shift
	case "$command" in
	exec | logs | stop | start | restart) exec docker "$command" "${options[@]}" "$id" "$@" ;;
	*) die "o app ainda é o de antes dos slots, e \"compose $command\" só vale depois da primeira troca: ./app.sh update" ;;
	esac
}

# `app` vira o slot em uso, para o crontab e os comandos de sempre não mudarem a cada troca.
cmd_compose() {
	local args=("$@") i active old
	active="$(active_slot)"
	old="$(slot_container "${active:-a}" -a)"
	if [ -n "$old" ] && is_old_app "$old"; then compose_old_app "$old" "$@"; fi
	for i in "${!args[@]}"; do
		if [ "${args[$i]}" = "$SLOT_SERVICE" ]; then
			args[i]="$SLOT_SERVICE-${active:-a}"
			break
		fi
	done
	exec docker compose "${args[@]}"
}

# Lido por inteiro antes de executar: o `update` troca este arquivo no meio do caminho.
main() {
	local cmd="${1:-}"
	shift || true
	case "$cmd" in
	prepare) cmd_prepare "$@" ;;
	update | rollback | status | backup | restore | compose | site)
		require_env
		"cmd_$cmd" "$@"
		;;
	apply-update) require_env && require_app_variables && cmd_apply_update "$@" ;;
	setup-proxy) require_env && lock_deploy && setup_proxy ;;
	auto-update) require_env && auto_update "$@" ;;
	*)
		sed -n '4,/^# -E/{/^# -E/d; s/^# \{0,1\}//p}' "${BASH_SOURCE[0]}"
		[ -z "$cmd" ] || [ "$cmd" = help ] || exit 1
		;;
	esac
}
main "$@"
exit
