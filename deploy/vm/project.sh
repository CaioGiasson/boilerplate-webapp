# O que é deste projeto no deploy. É o único arquivo desta pasta para mudar em cada projeto; nome, imagem, endereço e portas
# ficam no .env da máquina. O `update` substitui este arquivo pelo da imagem nova: mude no repositório, não na máquina.

# Variáveis do .env sem as quais o app não funciona. O `update` recusa a versão se faltar uma, e a anterior segue no ar.
REQUIRED=(SPACES_BUCKET SPACES_ACCESS_KEY_ID SPACES_SECRET_ACCESS_KEY EMAIL_FROM BREVO_API_KEY)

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

# Os testes das dependências, uma por linha: "✓ nome" ou "✗ nome — motivo". Uso: run_healthcheck <container>
run_healthcheck() {
	docker exec "$1" timeout 60 npm run --silent healthcheck 2>&1 || true
}

# Testes do slot novo, antes das visitas; o commit, o banco e a página já foram conferidos.
# Uso: check_slot <container> update|rollback
# Só o que impede o app de atender: uma dependência opcional fora do ar não pode travar o deploy. Num rollback, o
# armazenamento só gera aviso: a versão que sai usa o mesmo, e recusar tiraria a saída de emergência.
check_slot() {
	local output name failed=''
	output="$(run_healthcheck "$1")"
	for name in environment database spaces jwt; do
		! grep -q "^✓ $name" <<<"$output" || continue
		if [ "$name" = spaces ] && [ "$2" = rollback ]; then
			echo 'AVISO: o armazenamento de arquivos (Spaces) não respondeu. O rollback continua.' >&2
		else
			failed="$failed $name"
		fi
	done
	[ -n "$failed" ] || return 0
	echo "FALHOU no teste de dependências:$failed" >&2
	grep '^✗' <<<"$output" >&2 || true
	return 1
}

# Antes de o timer gastar a única tentativa da imagem: o que está fora do ar para a versão atual reprovaria também a
# nova, e pode voltar sozinho. Uso: check_dependencies <container no ar>
check_dependencies() {
	! run_healthcheck "$1" | grep '^✗ spaces'
}
