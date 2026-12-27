#!/usr/bin/env bash
# Publica a imagem de produção a partir de um PC (Git Bash no Windows, Linux ou Mac). Reserva do workflow Release, para
# quando o GitHub Actions está fora. Quando usar: docs/operators/release.md
#   bash scripts/release/publish.sh check           confere o PC; não monta nem publica
#   bash scripts/release/publish.sh build <sha>     monta a imagem; não publica
#   bash scripts/release/publish.sh publish <sha>   envia a imagem já montada (SHA e `latest`). A VM INSTALA SOZINHA
# Monta em uma pasta temporária, a partir do commit: o que não foi commitado não entra. Outra imagem: exporte APP_IMAGE.
set -euo pipefail

# Sem isto, o Git Bash reescreve argumentos como caminhos do Windows.
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'

MIN_FREE_GB=15

die() {
	echo "PAROU: $*" >&2
	exit 1
}

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
remote="$(git remote get-url origin)"
repository="$(sed -E 's#\.git$##; s#.*[:/]([^/]+/[^/]+)$#\1#' <<<"$remote")"
IMAGE="${APP_IMAGE:-ghcr.io/$(tr '[:upper:]' '[:lower:]' <<<"$repository")}"

check() {
	command -v docker >/dev/null || die 'instale o Docker'
	[ "$(docker info --format '{{.OSType}}' 2>/dev/null || true)" = linux ] ||
		die 'abra o Docker e use containers Linux'
	docker buildx version >/dev/null || die 'falta o buildx no Docker'
	local free
	free=$(($(df -Pk . | awk 'NR==2 {print $4}') / 1024 / 1024))
	[ "$free" -ge "$MIN_FREE_GB" ] || die "são precisos $MIN_FREE_GB GB livres, e há $free"
	git fetch -q origin main || die 'o Git não tem acesso ao repositório'
	grep -qs 'ghcr.io' "$HOME/.docker/config.json" || echo 'AVISO: sem login salvo no ghcr.io. Rode: docker login ghcr.io'
	echo "Tudo certo para montar $IMAGE."
}

require_sha() {
	[[ "$1" =~ ^[0-9a-f]{40}$ ]] || die 'informe o SHA completo, com 40 caracteres'
}

build() {
	local sha="$1" source
	require_sha "$sha"
	check
	git merge-base --is-ancestor "$sha" origin/main || die 'esse commit não está na main'
	source="$(mktemp -d)"
	# shellcheck disable=SC2064
	trap "rm -rf '$source'" EXIT
	# Com quebra de linha do Windows, os scripts da imagem não funcionam na VM.
	git -c core.autocrlf=false -c core.eol=lf archive "$sha" | tar -x -C "$source"
	! grep -q $'\r' "$source/deploy/vm/app.sh" || die 'deploy/vm/app.sh saiu com quebra de linha do Windows'
	(cd "$source" && docker build --platform linux/amd64 --build-arg APP_COMMIT="$sha" \
		--label "org.opencontainers.image.source=https://github.com/$repository" -t "$IMAGE:$sha" .)
	echo "Imagem montada: $IMAGE:$sha. Nada foi publicado."
}

publish() {
	local sha="$1" revision
	require_sha "$sha"
	revision="$(docker image inspect -f '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$IMAGE:$sha" 2>/dev/null || true)"
	[ "$revision" = "$sha" ] || die "monte antes: bash scripts/release/publish.sh build $sha"
	docker push "$IMAGE:$sha"
	# A VM baixa a `latest`; por isso ela vai por último.
	docker buildx imagetools create --prefer-index=false -t "$IMAGE:latest" "$IMAGE:$sha"
	echo "Publicada. No endereço público, /api/ready deve passar a mostrar: $sha"
}

case "${1:-}" in
check) check ;;
build) build "${2:-}" ;;
publish) publish "${2:-}" ;;
*)
	sed -n '2,7p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
	exit 2
	;;
esac
