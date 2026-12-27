# O que é deste projeto no deploy. É o único arquivo desta pasta para mudar em cada projeto; nome, imagem, endereço e portas
# ficam no .env da máquina. O `update` substitui este arquivo pelo da imagem nova: mude no repositório, não na máquina.

# Variáveis do .env sem as quais nem adianta tentar.
REQUIRED=(APP_IMAGE COMPOSE_PROJECT_NAME APP_BASE_URL MONGO_DATABASE MONGO_ROOT_PASSWORD SPACES_BUCKET
	SPACES_ACCESS_KEY_ID SPACES_SECRET_ACCESS_KEY EMAIL_FROM BREVO_API_KEY)

# READY_PATH responde JSON com `commit`; PAGE_PATH precisa responder 200, sem redirecionar.
READY_PATH=/api/ready
PAGE_PATH=/pt
# Quanto esperar o slot novo responder, e quanto esperar o endereço público mostrar a versão nova.
START_TIMEOUT_SECONDS=90
PUBLIC_TIMEOUT_SECONDS=20
# Quanto o slot antigo espera os pedidos que o nginx recebeu antes da troca. Igual ao proxy_read_timeout do site.
PROXY_DRAIN_SECONDS=60
# Memória livre para subir o segundo app: meça o seu com `docker stats` e dê folga.
MIN_FREE_MB="${DEPLOY_MIN_FREE_MB:-600}"
# Backups feitos pelo `update` que ficam guardados. Os do comando `backup` nunca são apagados.
KEEP_UPDATE_BACKUPS=5

# Testes do slot novo, antes das visitas; o commit, o banco e a página já foram conferidos. Uso: check_slot <container>.
# Só o que impede o app de atender: uma dependência opcional fora do ar não pode travar o deploy.
check_slot() {
	local output name failed=''
	output="$(docker exec "$1" npm run --silent healthcheck 2>&1 || true)"
	for name in environment database spaces jwt; do
		grep -q "^✓ $name" <<<"$output" || failed="$failed $name"
	done
	[ -n "$failed" ] || return 0
	echo "FALHOU no teste de dependências:$failed" >&2
	grep '^✗' <<<"$output" >&2 || true
	return 1
}
