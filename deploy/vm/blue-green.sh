# Troca de versão entre dois slots, A e B, atrás do nginx da máquina. Igual em todos os projetos: o que é de cada um está
# no project.sh e no .env. Carregado pelo app.sh, que antes define `say`, `die`, os nomes e as portas, `check_slot` e
# `deploy_failed`, que diz como ficou o site e encerra.
#
# O slot em uso é o que está no arquivo do nginx (UPSTREAM_FILE). Tags da imagem, só desta máquina (LOCAL_IMAGE):
#   slot-a, slot-b   versão de cada slot. O compose usa estas, e não a `latest`: baixar uma imagem não mexe em nada
#   previous         versão que estava no ar antes da última troca
#
# As funções chamadas em `if` ou com `||` não param sozinhas em um erro: cada passo delas trata o seu.

TARGET=''
# update ou rollback: o `check_slot` do projeto pode exigir menos de um rollback.
DEPLOY_KIND=update
# Porta que o nginx usava, só enquanto a troca não foi confirmada.
PREVIOUS_PORT=''
# Processos do nginx de antes da última recarga.
OLD_PROXY_WORKERS=''

as_root() {
	if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo ${SUDO_FLAGS:-} "$@"; fi
}

upstream_content() {
	printf '# Escrito pelo script de deploy: o slot que recebe as visitas.\nupstream %s {\n    server 127.0.0.1:%s;\n    keepalive 16;\n}\n' "$UPSTREAM_NAME" "$1"
}

slot_port() {
	if [ "$1" = a ]; then echo "$SLOT_A_PORT"; else echo "$SLOT_B_PORT"; fi
}

other_slot() {
	if [ "$1" = a ]; then echo b; else echo a; fi
}

# Vazio se o nginx ainda não tem o arquivo.
active_slot() {
	if grep -qs "127.0.0.1:$SLOT_A_PORT;" "$UPSTREAM_FILE"; then
		echo a
	elif grep -qs "127.0.0.1:$SLOT_B_PORT;" "$UPSTREAM_FILE"; then
		echo b
	fi
}

# Uso: slot_container a|b [opções do docker ps]. Antes dos slots, o app era um serviço só, na porta do slot A.
slot_container() {
	local slot=$1 service services
	shift
	services="$SLOT_SERVICE-$slot"
	[ "$slot" != a ] || services="$services $SLOT_SERVICE"
	for service in $services; do
		docker ps -q "$@" --filter "label=com.docker.compose.project=$DEPLOY_NAME" \
			--filter "label=com.docker.compose.service=$service" --filter label=com.docker.compose.oneoff=False
	done | sed -n 1p # e não `head`, que fecharia o pipe no meio e faria a função falhar
}

# O container é do app de antes dos slots, que não existe mais no compose?
is_old_app() {
	[ "$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.service" }}' "$1")" = "$SLOT_SERVICE" ]
}

image_revision() {
	docker image inspect -f '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$1" 2>/dev/null || true
}

# Para mostrar: o commit e, se a imagem saiu de uma release, o número dela.
describe_image() {
	local version
	version="$(docker image inspect -f '{{ index .Config.Labels "org.opencontainers.image.version" }}' "$1" 2>/dev/null || true)"
	echo "$(image_revision "$1")${version:+ ($version)}"
}

slot_revision() {
	local id
	id="$(slot_container "$1" -a)"
	[ -z "$id" ] || describe_image "$(docker inspect -f '{{ .Image }}' "$id")"
}

stop_slot() {
	local id
	id="$(slot_container "$1")"
	[ -z "$id" ] || docker stop "$id" >/dev/null
}

proxy_uses_upstream_file() {
	grep -RqsF "include $UPSTREAM_FILE;" "$NGINX_DIR/sites-enabled" "$NGINX_DIR/conf.d"
}

log_deploy() {
	# Se o SSH cair, o deploy segue até o fim, e o que ele disse fica no deploy.log. O `tee` precisa sobreviver ao Ctrl+C
	# para o script conseguir desfazer a troca.
	trap '' HUP
	exec > >(trap '' INT TERM && exec tee -a "$ROOT/deploy.log") 2>&1
}

# Só um deploy por vez. A trava vale até o script terminar, inclusive depois do `exec` do update.
lock_deploy() {
	[ -z "${DEPLOY_LOCKED:-}" ] || return 0
	log_deploy
	exec 9>>"$ROOT/.deploy.lock"
	# Sem versão nova, o timer da atualização automática segura a trava por poucos segundos.
	flock -w 15 9 || die "já existe um deploy em andamento, talvez o automático. Acompanhe: tail -f $ROOT/deploy.log"
	export DEPLOY_LOCKED=1
}

# Sobe um serviço de que o app depende, como o banco. Nunca o recria: isso derruba o site e só acontece com uma ordem à parte.
start_service() {
	local service=$1 id wanted current
	id="$(docker compose ps -aq "$service")"
	if [ -n "$id" ]; then
		wanted="$(docker compose config --hash "$service" | awk '{ print $2 }')"
		current="$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.config-hash" }}' "$id")"
		[ "$wanted" = "$current" ] ||
			die "a configuração do $service mudou, e aplicá-la derruba o site por alguns segundos. Nada foi mudado. Para aplicar: $0 compose up -d --wait $service. Depois, repita o comando."
	fi
	docker compose up -d --no-build --no-recreate --wait "$service"
}

# Para antes de qualquer mudança se a troca não puder terminar.
check_can_deploy() {
	local active available
	command -v curl >/dev/null || die 'instale o curl: é com ele que o deploy testa a versão nova. Nada foi mudado.'
	active="$(active_slot)"
	if [ -n "$(slot_container a)$(slot_container b)" ]; then
		if [ -z "$active" ] || ! proxy_uses_upstream_file; then
			die "o nginx ainda não sabe trocar de slot. Nada foi mudado. Rode uma vez: $0 setup-proxy. Depois, repita o comando."
		fi
		available="$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo)"
		[ "$available" -ge "$MIN_FREE_MB" ] ||
			die "só há $available MB de memória disponíveis, e o segundo app precisa de $MIN_FREE_MB MB. Nada foi mudado, e a versão atual continua no ar. Se é ela que consome a memória, pare-a e repita o comando (o site fica fora do ar enquanto isso): $0 compose stop app"
	fi
	# Pede a senha do sudo agora, e não no meio da troca. O nginx é dividido com outros sites, que podem ter um erro.
	# Recarregar também acerta o caso de um deploy morto entre escrever o arquivo e avisar o nginx.
	if proxy_uses_upstream_file; then
		reload_proxy || die 'o nginx não aceita a configuração atual, talvez por causa de outro site. Nada foi mudado. Confira: sudo nginx -t'
	else
		as_root true
	fi
}

# Escolhe o slot livre (TARGET) e põe a imagem nele, sem subir nada.
prepare_target() {
	local active
	active="$(active_slot)"
	TARGET="$(other_slot "${active:-b}")"
	docker tag "$1" "$LOCAL_IMAGE:slot-$TARGET"
}

# Roda um comando na versão de um slot, em um container à parte. Uso: run_in_slot a|b <comando>
run_in_slot() {
	local slot=$1
	shift
	docker compose run --rm --no-deps -T "$SLOT_SERVICE-$slot" "$@"
}

# Código HTTP da resposta de READY_PATH e o commit que ela informa. Uso: read_ready <base> [opções do curl]
read_ready() {
	local base=$1 body
	shift
	body="$(curl -s -m 10 -w '\n%{http_code}' "$@" "$base$READY_PATH" || true)"
	READY_CODE="${body##*$'\n'}"
	READY_COMMIT="$(printf '%s' "$body" | sed -nE 's/.*"commit": ?"([^"]*)".*/\1/p')"
}

page_answers() {
	local base=$1
	shift
	[ "$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$@" "$base$PAGE_PATH" || true)" = 200 ]
}

# O slot responde com o commit esperado, abre a página e passa em `check_slot`, do script que carregou este arquivo.
test_target() {
	local expected=$1 base deadline host=${PUBLIC_URL#*://}
	local headers=(-H "Host: $host" -H "X-Forwarded-Host: $host" -H "X-Forwarded-Proto: ${PUBLIC_URL%%://*}")
	base="http://127.0.0.1:$(slot_port "$TARGET")"
	deadline=$((SECONDS + START_TIMEOUT_SECONDS))
	while :; do
		read_ready "$base"
		# 404: versão anterior a essa rota, em um rollback. Vale o teste da página.
		if [ "$READY_CODE" = 200 ] || [ "$READY_CODE" = 404 ]; then break; fi
		if [ "$(docker inspect -f '{{ .RestartCount }}' "$(slot_container "$TARGET" -a)")" != 0 ]; then
			echo "FALHOU: o app do slot $TARGET caiu ao iniciar" >&2
			return 1
		fi
		if [ "$SECONDS" -ge "$deadline" ]; then
			echo "FALHOU: o slot $TARGET não ficou pronto em $START_TIMEOUT_SECONDS s ($READY_PATH: $READY_CODE)" >&2
			return 1
		fi
		sleep 1
	done
	TARGET_READY_CODE=$READY_CODE
	if [ "$READY_CODE" = 200 ] && [ "$READY_COMMIT" != "$expected" ]; then
		echo "FALHOU: o slot $TARGET responde com o commit '$READY_COMMIT', e o esperado era '$expected'" >&2
		return 1
	fi
	if ! page_answers "$base" "${headers[@]}"; then
		echo "FALHOU: $PAGE_PATH não abre no slot $TARGET" >&2
		return 1
	fi
	check_slot "$(slot_container "$TARGET")" "$DEPLOY_KIND"
}

public_shows() {
	local expected=$1 deadline=$((SECONDS + PUBLIC_TIMEOUT_SECONDS))
	while :; do
		read_ready "$PUBLIC_URL"
		if [ "$READY_CODE" = "$TARGET_READY_CODE" ] && { [ "$READY_CODE" = 404 ] || [ "$READY_COMMIT" = "$expected" ]; } &&
			page_answers "$PUBLIC_URL"; then
			return 0
		fi
		if [ "$SECONDS" -ge "$deadline" ]; then
			echo "FALHOU: $PUBLIC_URL não mostrou a versão nova ($READY_PATH: $READY_CODE, commit '$READY_COMMIT')" >&2
			return 1
		fi
		sleep 1
	done
}

reload_proxy() {
	OLD_PROXY_WORKERS="$(pgrep -f '^nginx: worker process' || true)"
	as_root nginx -t -q && as_root systemctl reload nginx
}

# Escreve ao lado e troca de uma vez: um arquivo pela metade impediria o nginx de iniciar, com todos os sites da máquina.
write_as_root() {
	as_root tee "$1.new" >/dev/null && as_root chmod 644 "$1.new" && as_root mv -f "$1.new" "$1"
}

write_upstream() {
	as_root install -d -m 755 "$(dirname "$UPSTREAM_FILE")" && upstream_content "$1" | write_as_root "$UPSTREAM_FILE"
}

# Desfaz uma troca que falhou ou foi interrompida: as visitas voltam, e o slot novo para.
abort_launch() {
	trap '' INT TERM
	if [ -n "$PREVIOUS_PORT" ]; then
		echo 'Devolvendo as visitas para o slot anterior' >&2
		if ! write_upstream "$PREVIOUS_PORT" || ! reload_proxy; then
			# O slot novo fica no ar: o nginx pode estar mandando visitas para ele.
			echo 'ATENÇÃO: não consegui devolver as visitas. Confira: sudo nginx -t' >&2
			return 0
		fi
		PREVIOUS_PORT=''
		wait_old_requests
	fi
	stop_slot "$TARGET" || true
}

# Aponta o nginx para o TARGET e confere pelo endereço público.
switch_proxy() {
	local expected=$1
	if ! proxy_uses_upstream_file; then
		write_upstream "$(slot_port "$TARGET")" || return 1
		echo 'O nginx ainda não usa os slots: falta instalar o site dele.'
		return 0
	fi
	PREVIOUS_PORT="$(slot_port "$(active_slot)")"
	write_upstream "$(slot_port "$TARGET")" && reload_proxy && public_shows "$expected" || return 1
	PREVIOUS_PORT=''
}

# O nginx só abre a conexão com o app depois de receber o pedido inteiro. Um envio lento, começado antes da troca, ainda
# vai para o slot antigo: ele precisa ficar no ar até os processos antigos do nginx acabarem.
wait_old_requests() {
	local pid deadline=$((SECONDS + PROXY_DRAIN_SECONDS))
	for pid in $OLD_PROXY_WORKERS; do
		while [ -d "/proc/$pid" ] && [ "$SECONDS" -lt "$deadline" ]; do sleep 1; done
	done
}

# Sobe o TARGET, testa, troca o nginx e para o slot antigo. Se falhar, o slot antigo segue como estava.
launch_target() {
	local active old old_image expected
	active="$(other_slot "$TARGET")"
	expected="$(image_revision "$LOCAL_IMAGE:slot-$TARGET")"
	trap 'abort_launch; deploy_failed' INT TERM
	old="$(slot_container "$TARGET" -a)"
	# Sobra de uma primeira troca interrompida: ocupa a porta do slot A.
	if [ -n "$old" ] && is_old_app "$old"; then
		stop_slot "$TARGET" && docker rm "$old" >/dev/null || return 1
	fi
	say "Subindo a versão nova no slot $TARGET, ainda sem visitas"
	if ! docker compose up -d --no-build --no-deps "$SLOT_SERVICE-$TARGET" || ! test_target "$expected"; then
		abort_launch
		return 1
	fi
	say "Trocando as visitas para o slot $TARGET"
	if ! switch_proxy "$expected"; then
		abort_launch
		return 1
	fi
	trap - INT TERM

	old="$(slot_container "$active" -a)"
	[ -n "$old" ] || return 0
	old_image="$(docker inspect -f '{{ .Image }}' "$old")"
	# Reinstalar a mesma versão não apaga a referência à anterior.
	if [ "$old_image" != "$(docker image inspect -f '{{ .Id }}' "$LOCAL_IMAGE:slot-$TARGET")" ]; then
		docker tag "$old_image" "$LOCAL_IMAGE:previous" || true
	fi
	wait_old_requests
	say "Parando o slot $active, que antes termina o que começou (até o prazo do compose)"
	if ! stop_slot "$active"; then
		echo "AVISO: o slot $active não parou. Rode: docker stop $old" >&2
	elif is_old_app "$old"; then
		docker rm "$old" >/dev/null || true
	fi
}

# Uma vez por máquina: o nginx passa a ler o slot em uso de um arquivo próprio. O resto do site fica como está. Serve ao
# site que já tem o bloco `upstream` e ao que aponta o proxy_pass direto para a porta do app.
setup_proxy() {
	local site backup target="127\\.0\\.0\\.1:$SLOT_A_PORT"
	if proxy_uses_upstream_file; then
		echo 'O nginx já usa os slots. Nada a fazer.'
		return 0
	fi
	site="$(grep -RlsE "^[[:space:]]*(upstream[[:space:]]+${UPSTREAM_NAME}[[:space:]]*\{|proxy_pass[[:space:]]+http://$target[/;])" "$NGINX_DIR/sites-enabled" "$NGINX_DIR/conf.d" | sort -u || true)"
	[ -n "$site" ] || die "não achei em $NGINX_DIR um site com proxy_pass para 127.0.0.1:$SLOT_A_PORT. Instale antes o site do nginx."
	[ "$(wc -l <<<"$site")" -eq 1 ] || die "mais de um site usa a porta $SLOT_A_PORT. Nada foi mudado: "$'\n'"$site"
	site="$(readlink -f "$site")"
	backup="$ROOT/nginx-antes-dos-slots-$(date +%F-%H%M%S).conf"
	as_root cat "$site" >"$backup"
	[ -s "$backup" ] || die "não consegui copiar $site"

	[ -n "$(active_slot)" ] || write_upstream "$SLOT_A_PORT"
	awk -v name="$UPSTREAM_NAME" -v file="$UPSTREAM_FILE" -v target="127.0.0.1:$SLOT_A_PORT" '
		BEGIN { print "include " file ";" }
		$1 == "upstream" && ($2 == name || $2 == name "{") { skip = 1 }
		!skip { sub("http://" target ";", "http://" name ";"); sub("http://" target "/", "http://" name "/"); print }
		skip && /}/ { skip = 0 }
	' "$backup" | write_as_root "$site"
	if reload_proxy && page_answers "$PUBLIC_URL"; then
		echo "Pronto: o nginx lê o slot em uso de $UPSTREAM_FILE. Cópia do site anterior: $backup"
		return 0
	fi
	write_as_root "$site" <"$backup"
	reload_proxy || true
	die 'o nginx não aceitou a mudança ou o site não respondeu. Voltei o arquivo anterior.'
}
