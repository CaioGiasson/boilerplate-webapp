#!/usr/bin/env bash
# Deixa um PC com Windows rodando os workflows de um repositório PRIVADO (release, builds e Docker), sem gastar minutos do GitHub.
# Rode no Git Bash. Pode rodar de novo sem estragar nada. Guia: docs/operators/self-hosted-runner.md
#
#   bash scripts/release/install-runner.sh                      este repositório, 1 job por vez
#   bash scripts/release/install-runner.sh dono/repo 2          outro repositório, 2 jobs ao mesmo tempo
#   bash scripts/release/install-runner.sh dono/repo 1 --recadastrar
#
# Cria um Linux separado no WSL, com Docker próprio. O Docker Desktop e os seus outros Linux não são alterados, e nenhuma
# pasta do Windows é ligada a ele. Todos os repositórios usam o mesmo Linux. Se o PC já tem um com outro nome:
#   RUNNER_DISTRO=nome-dele bash scripts/release/install-runner.sh dono/repo
#
# Para desfazer: apague <nome do Linux>.vbs da pasta de inicialização (shell:startup), rode
# "wsl --unregister <nome do Linux>" e remova o runner em Settings > Actions > Runners no GitHub.
set -euo pipefail

alvo=${1:-$(git remote get-url origin 2>/dev/null | sed -E 's#\.git$##; s#.*[:/]([^/]+/[^/]+)$#\1#' || true)}
quantidade=${2:-1}
refazer=0
[ "${3:-}" != --recadastrar ] || refazer=1
distro=${RUNNER_DISTRO:-github-runner}
nome=$(hostname | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9\n' '-')
pasta=${alvo//\//-}

# O Git Bash trocaria caminhos do Linux (/root/...) por caminhos do Windows.
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' WSL_UTF8=1

passo() { printf '\n==> %s\n' "$*"; }
erro() {
	printf 'ERRO: %s\n' "$*" >&2
	exit 1
}
no_linux() { wsl.exe -d "$distro" -u root --exec "$@"; }
envia() { no_linux bash -c "echo $(base64 -w0 <<<"$1") | base64 -d > $2" </dev/null || erro "não consegui copiar $2"; }

[[ $alvo =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || erro "repositório inválido: $alvo. Use dono/repo"
[[ $quantidade =~ ^[1-8]$ ]] || erro 'a quantidade vai de 1 a 8'
[[ $distro =~ ^[A-Za-z0-9._-]+$ ]] || erro "nome de Linux inválido: $distro"
command -v cygpath >/dev/null || erro 'rode no Git Bash'
command -v wsl.exe >/dev/null || erro 'o WSL não está instalado'
# Sem login, o GitHub só mostra repositório público. Nele, a PR de um estranho poderia rodar código neste PC.
visivel=$(curl -s -o /dev/null -w '%{http_code}' "https://api.github.com/repos/$alvo" || true)
[ "$visivel" = 404 ] || erro "não confirmei que $alvo é privado (resposta $visivel). Em repositório público, use ubuntu-latest"

fase1=$(cat <<'FASE1_FIM'
#!/usr/bin/env bash
# Fase 1: isola o Linux do runner do Windows e liga o systemd.
set -euo pipefail
id -u runner >/dev/null 2>&1 || useradd --create-home --shell /bin/bash runner
cat > /etc/wsl.conf <<'CONF'
[boot]
systemd=true
[user]
default=runner
# Sem os discos e programas do Windows.
[automount]
enabled=false
[interop]
enabled=false
appendWindowsPath=false
CONF
touch /etc/runner-fase1
FASE1_FIM
)

fase2=$(cat <<'FASE2_FIM'
#!/usr/bin/env bash
# Fase 2: Docker, limpeza semanal e cadastro do runner. Pode rodar de novo sem estragar nada.
# Uso: fase2.sh <pasta> <url> <nome do PC> <quantidade> <refazer 0|1>   (token na entrada padrao; vazio = ja cadastrado)
set -euo pipefail
folder=$1 url=$2 host=$3 count=$4 redo=$5
IFS= read -r token || true
token=${token//[^A-Za-z0-9]/}
exec </dev/null
package=/home/runner/runner.tar.gz
export DEBIAN_FRONTEND=noninteractive

systemctl is-system-running --wait >/dev/null 2>&1 || true

if ! docker compose version >/dev/null 2>&1; then
	echo '==> Instalando Docker e ferramentas'
	apt-get update -q
	apt-get install -y -q --no-install-recommends docker.io docker-buildx docker-compose-v2 \
		ca-certificates sudo curl git jq openssl tar unzip xz-utils
fi
usermod -aG docker runner
# Como nas maquinas do GitHub: jobs instalam pacotes (ex.: playwright install --with-deps). So vale neste Linux.
echo 'runner ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/runner
chmod 440 /etc/sudoers.d/runner
systemctl enable --now docker

cat > /etc/systemd/system/docker-limpeza.service <<'UNIT'
[Unit]
Description=Remove imagens e cache do Docker sem uso ha mais de 7 dias
[Service]
Type=oneshot
ExecStart=/usr/bin/docker system prune --all --force --filter until=168h
ExecStart=/usr/bin/docker builder prune --all --force --filter until=168h
UNIT
cat > /etc/systemd/system/docker-limpeza.timer <<'UNIT'
[Unit]
Description=Limpeza semanal do Docker
[Timer]
OnCalendar=weekly
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now docker-limpeza.timer

download_runner() {
	[ ! -f "$package" ] || return 0
	echo '==> Baixando o runner do GitHub'
	local release asset file_url digest
	release=$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest)
	asset=$(jq -r '.assets[] | select(.name | test("^actions-runner-linux-x64-[0-9.]+\\.tar\\.gz$")) | "\(.browser_download_url) \(.digest)"' <<<"$release")
	read -r file_url digest <<<"$asset"
	[[ "$digest" == sha256:* ]] || { echo 'ERRO: o GitHub nao informou o SHA-256 do runner' >&2; exit 1; }
	curl -fsSL -o "$package.partial" "$file_url"
	echo "${digest#sha256:}  $package.partial" | sha256sum --check --quiet
	mv "$package.partial" "$package"
}

rm -f "$package"
# Cada runner roda um job por vez: varios runners = varios jobs em paralelo.
for i in $(seq 1 "$count"); do
	dir=/home/runner/runners/$folder-$i
	name=${host}-${folder,,}-$i
	if [ "$redo" = 1 ] && [ -f "$dir/.runner" ]; then
		echo "==> Removendo o cadastro anterior de $name"
		(cd "$dir" && { ./svc.sh stop || true; ./svc.sh uninstall || true; })
		rm -f "$dir/.runner" "$dir/.credentials" "$dir/.credentials_rsaparams" "$dir/.service"
	fi
	if [ ! -f "$dir/.instalado" ]; then
		download_runner
		mkdir -p "$dir"
		tar -xzf "$package" -C "$dir"
		chown -R runner:runner /home/runner/runners
		"$dir/bin/installdependencies.sh" >/dev/null
		touch "$dir/.instalado"
	fi
	cd "$dir"
	if [ ! -f .runner ]; then
		[ -n "$token" ] || { echo 'ERRO: falta o token de cadastro' >&2; exit 1; }
		echo "==> Cadastrando $name no GitHub"
		runuser -u runner -- ./config.sh --unattended --replace --url "$url" --token "$token" --name "$name"
	fi
	[ -f .service ] || ./svc.sh install runner
	./svc.sh start >/dev/null
	systemctl is-active "$(cat .service)"
done
rm -f "$package"

echo '==> Testando'
runuser -u runner -- docker info --format 'Docker {{.ServerVersion}}: {{.NCPU}} CPUs, {{.MemTotal}} bytes de memoria'
runuser -u runner -- docker run --rm hello-world | grep 'Hello from Docker'
df -h / | tail -1
FASE2_FIM
)

instalados=$(wsl.exe --list --quiet </dev/null | tr -d '\r\0' || true)
if ! grep -qxF "$distro" <<<"$instalados"; then
	passo "Criando o Linux '$distro' (Ubuntu 24.04)"
	wsl.exe --install --distribution Ubuntu-24.04 --name "$distro" --no-launch </dev/null ||
		erro 'não consegui criar o Linux. Se a opção --name não foi reconhecida, rode "wsl --update" e tente de novo'
fi

if ! no_linux test -f /etc/runner-fase1 </dev/null; then
	passo 'Isolando o Linux do Windows'
	envia "$fase1" /root/fase1.sh
	no_linux bash /root/fase1.sh </dev/null || erro 'a fase 1 falhou'
	wsl.exe --terminate "$distro" </dev/null >/dev/null
fi

passo 'Mantendo o Linux ligado sempre que você entrar no Windows'
# Sem um programa do Windows aberto nele, o WSL desliga o Linux. O .vbs roda sem janela.
inicio="$(cygpath -u "$APPDATA")/Microsoft/Windows/Start Menu/Programs/Startup/$distro.vbs"
printf '%s\r\n' \
	'Set shell = CreateObject("WScript.Shell")' \
	'Do' \
	"  shell.Run \"wsl.exe -d $distro -u root --exec sleep infinity\", 0, True" \
	'  WScript.Sleep 15000' \
	'Loop' >"$inicio"
if ! no_linux pgrep -fx 'sleep infinity' </dev/null >/dev/null; then
	wscript.exe "$(cygpath -w "$inicio")" </dev/null >/dev/null 2>&1 &
	disown
	sleep 3
fi

falta=0
for i in $(seq 1 "$quantidade"); do
	no_linux test -f "/home/runner/runners/$pasta-$i/.runner" </dev/null || falta=1
done
token=
if [ "$falta" = 1 ] || [ "$refazer" = 1 ]; then
	pagina="https://github.com/$alvo/settings/actions/runners/new"
	passo "Token de cadastro de $alvo"
	echo "Abra (deve abrir sozinha): $pagina"
	echo 'Escolha Linux. Em "Configure", copie o código que vem depois de --token. Ele vale 1 hora.'
	echo 'Cole aqui (não aparece na tela) e aperte Enter. Ele é secreto.'
	explorer.exe "$pagina" >/dev/null 2>&1 || true
	read -rsp 'Token: ' token
	echo
	if [[ $token =~ --token[[:space:]]+([^[:space:]]+) ]]; then token=${BASH_REMATCH[1]}; fi
	[ -n "$token" ] || erro 'nenhum token informado'
fi

passo 'Instalando Docker e o runner (alguns minutos na primeira vez)'
envia "$fase2" /root/fase2.sh
no_linux bash /root/fase2.sh "$pasta" "https://github.com/$alvo" "$nome" "$quantidade" "$refazer" <<<"$token" ||
	erro 'a instalação do runner falhou. O motivo está acima'

passo 'Energia'
echo 'Se o computador suspender, os jobs esperam na fila até ele voltar.'
read -rp 'Impedir a suspensão automática enquanto estiver na tomada? (s/N) ' resposta
if [[ $resposta =~ ^[sS] ]]; then
	powercfg.exe /change standby-timeout-ac 0
	powercfg.exe /change hibernate-timeout-ac 0
fi

printf '\nPRONTO: %s atende %s, com até %s job(s) ao mesmo tempo.\n' "$nome" "$alvo" "$quantidade"
echo "Falta dizer aos workflows: https://github.com/$alvo/settings/variables/actions, variável RUNNER com o valor self-hosted"
