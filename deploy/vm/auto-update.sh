# Atualização automática: um timer do systemd confere a `latest` a cada minuto e instala cada imagem uma vez só.
# Igual em todos os projetos. Carregado pelo app.sh, junto do blue-green.sh.
#
# Arquivos na pasta do deploy:
#   auto-update.tried    imagens já instaladas ou recusadas, uma por linha: o timer não repete nenhuma
#   auto-update.paused   existe enquanto a pausa durar
#   auto-update.last     como terminou a última tentativa do timer
#   auto-update.problem  por que a última volta não conseguiu nem começar. Some quando uma delas consegue

latest_id() {
	docker image inspect -f '{{ .Id }}' "$IMAGE:latest" 2>/dev/null || true
}

latest_was_tried() {
	grep -qsxF -e "$(latest_id)" "$ROOT/auto-update.tried"
}

# Vale também para o que é instalado à mão. É o que impede o timer de reinstalar uma versão retirada com `rollback`.
mark_latest_as_tried() {
	latest_was_tried || latest_id >>"$ROOT/auto-update.tried"
}

# O limite de tempo evita que um download travado segure a trava e impeça também o deploy manual.
pull_latest() {
	[ -z "${DEPLOY_SKIP_PULL:-}" ] || return 0
	{ timeout 15m docker pull -q "$IMAGE:latest" >/dev/null; } 2>&1
}

# Vai para o `status`, e não para o log, porque se repete a cada minuto. A imagem não é marcada: a próxima volta tenta.
auto_update_problem() {
	echo "$(date '+%F %T') $1" | tee "$ROOT/auto-update.problem" >&2
	return 1
}

# Uma volta do timer. Só escreve no log quando há versão nova.
auto_update_run() {
	local revision problem running code=0
	[ ! -e "$ROOT/auto-update.paused" ] || return 0
	exec 9>>"$ROOT/.deploy.lock"
	# Há um deploy em andamento: a próxima volta confere de novo.
	flock -n 9 || return 0
	export DEPLOY_LOCKED=1
	problem="$(pull_latest)" || auto_update_problem "não consegui baixar a latest: $problem"
	# A pausa pode ter chegado durante o download.
	[ ! -e "$ROOT/auto-update.paused" ] || return 0
	# Falta de memória, erro no nginx ou dependência fora do ar podem passar sozinhos, e não gastam a única tentativa da imagem.
	latest_was_tried || problem="$(check_can_deploy 2>&1)" || auto_update_problem "há versão nova, mas ainda não dá para instalar: $problem"
	if ! latest_was_tried; then
		running="$(slot_container "$(active_slot)")"
		[ -z "$running" ] || problem="$(check_dependencies "$running" 2>&1)" ||
			auto_update_problem "há versão nova, mas uma dependência está fora do ar: $problem"
	fi
	rm -f "${ROOT:?}/auto-update.problem"
	! latest_was_tried || return 0

	log_deploy
	revision="$(describe_image "$IMAGE:latest")"
	say "Atualização automática para $revision ($(date '+%F %T'))"
	# Marca antes: se a máquina desligar no meio, não tenta de novo sozinha.
	mark_latest_as_tried
	echo "$(date '+%F %T') começou a instalar $revision e não terminou" >"$ROOT/auto-update.last"
	# Instala a imagem conferida agora, mesmo que outra seja publicada no meio.
	DEPLOY_SKIP_PULL=1 bash "$ROOT/app.sh" update || code=$?
	if [ "$code" -eq 0 ]; then
		echo "$(date '+%F %T') instalou $revision" >"$ROOT/auto-update.last"
	else
		echo "$(date '+%F %T') FALHOU com $revision, e não tenta de novo. O motivo e o que fazer estão em $ROOT/deploy.log" >"$ROOT/auto-update.last"
	fi
	return "$code"
}

# O que o deploy roda como root, e nada além: recarregar o nginx e trocar o arquivo do upstream. Mudou um comando com
# `as_root` no caminho do `update`? Mude aqui também, e quem já ligou precisa repetir o `auto-update install`.
sudoers_content() {
	# No Debian, o PATH de um usuário comum não tem as pastas sbin, e a regra sairia sem o caminho do nginx.
	local command path PATH="$PATH:/usr/local/sbin:/usr/sbin:/sbin"
	for command in \
		"nginx -t -q" \
		"systemctl reload nginx" \
		"install -d -m 755 $(dirname "$UPSTREAM_FILE")" \
		"tee $UPSTREAM_FILE.new" \
		"chmod 644 $UPSTREAM_FILE.new" \
		"mv -f $UPSTREAM_FILE.new $UPSTREAM_FILE"; do
		path="$(command -v "${command%% *}")" || die "não achei o comando ${command%% *}. Nada foi instalado."
		echo "$(id -un) ALL=(root) NOPASSWD: $path ${command#* }"
	done
}

service_content() {
	cat <<EOF
[Unit]
Description=Atualiza $DEPLOY_NAME quando sai uma versão nova
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$(id -un)
ExecStart="$ROOT/app.sh" auto-update run
EOF
}

timer_content() {
	cat <<EOF
[Unit]
Description=Confere a cada minuto se saiu uma versão nova de $DEPLOY_NAME

[Timer]
OnBootSec=2min
OnUnitInactiveSec=1min
AccuracySec=5s

[Install]
WantedBy=timers.target
EOF
}

# O timer não tem quem digite a senha do sudo.
allow_without_password() {
	local rules
	rules="$(mktemp)"
	sudoers_content >"$rules"
	sudo visudo -cqf "$rules" || die 'o sudo não aceitou a regra. Nada foi instalado.'
	sudo install -m 440 -o root -g root "$rules" "$SUDOERS_FILE"
	# Esquece a senha digitada, para testar o que o timer vai encontrar.
	sudo -k
	if ! SUDO_FLAGS=-n write_upstream "$(slot_port "$(active_slot)")" || ! SUDO_FLAGS=-n reload_proxy; then
		die "o deploy ainda pede a senha do sudo, e a atualização automática não foi ligada. A regra está em $SUDOERS_FILE"
	fi
}

auto_update_install() {
	local problem
	lock_deploy
	proxy_uses_upstream_file || die "o nginx ainda não usa os slots. Rode antes: $0 setup-proxy"
	[ -n "$(active_slot)" ] || die 'não há versão no ar. Rode antes o update.'
	[ "$(id -u)" -eq 0 ] || allow_without_password
	# A imagem que já está na máquina não é reinstalada.
	mark_latest_as_tried
	problem="$(pull_latest)" || die "$(id -un) não consegue baixar a imagem, e a atualização automática não foi ligada: $problem"
	service_content | as_root tee "$SYSTEMD_DIR/$AUTO_UNIT.service" >/dev/null
	timer_content | as_root tee "$SYSTEMD_DIR/$AUTO_UNIT.timer" >/dev/null
	as_root chmod 644 "$SYSTEMD_DIR/$AUTO_UNIT.service" "$SYSTEMD_DIR/$AUTO_UNIT.timer"
	as_root systemctl daemon-reload
	as_root systemctl enable --now "$AUTO_UNIT.timer"
	auto_update_status
}

auto_update_status() {
	local state=desligada
	if [ -e "$ROOT/auto-update.paused" ]; then
		state="PAUSADA desde $(cat "$ROOT/auto-update.paused")"
	elif systemctl is-active --quiet "$AUTO_UNIT.timer" 2>/dev/null; then
		state="ligada, confere a cada minuto. Para pausar: $0 auto-update pause"
	fi
	echo "Atualização automática: $state"
	[ ! -s "$ROOT/auto-update.problem" ] || echo "PROBLEMA na última volta: $(cat "$ROOT/auto-update.problem")"
	[ ! -s "$ROOT/auto-update.last" ] || echo "Última do timer: $(cat "$ROOT/auto-update.last")"
}

auto_update_pause() {
	date '+%F %T' >"$ROOT/auto-update.paused"
	echo "Atualização automática pausada. Para voltar: $0 auto-update resume"
}

auto_update() {
	case "${1:-}" in
	install) auto_update_install ;;
	pause)
		auto_update_pause
		echo 'Um deploy já em andamento segue até o fim.'
		;;
	resume)
		rm -f "${ROOT:?}/auto-update.paused"
		auto_update_status
		;;
	status) auto_update_status ;;
	run) auto_update_run ;;
	*) die 'use: auto-update install, pause, resume ou status' ;;
	esac
}
