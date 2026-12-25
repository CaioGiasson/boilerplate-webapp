# Desligamento (REL-03)

`src/lib/gracefulShutdown.ts`, registrado em `src/instrumentation-node.ts`. Ao receber SIGTERM (deploy, `docker stop`, Kubernetes, PM2) ou SIGINT (Ctrl+C):

1. Para de aceitar conexões e espera as respostas em andamento.
2. Ao mesmo tempo, roda os hooks de `registerShutdownHook`: o worker para de pegar jobs e espera o que está rodando.
3. Desconecta o Prisma e sai com código 0.
4. Se isso passar de `SHUTDOWN_TIMEOUT_SECONDS` (padrão 25), registra `Graceful shutdown: timed out` e sai com código 1. O job interrompido volta à fila quando a trava dele vence, em até 60 s.

## Quem trata o sinal

O Next tem um tratamento próprio, que sai sem esperar o job. `NEXT_MANUAL_SIG_HANDLE=1` desliga esse tratamento, e a variável precisa existir **antes** de o processo iniciar (no `.env` não funciona).

| Como o app sobe                          | O que fazer                                                                                                             |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Imagem Docker (`Dockerfile`)             | Nada: a variável já está na imagem                                                                                      |
| `npm start` no terminal                  | Nada: `scripts/next-port.mjs` define a variável                                                                         |
| Supervisor (systemd, PM2, `CMD` próprio) | Usar `node scripts/next-port.mjs start`, não `npm start`: o npm não repassa o SIGTERM, e o app antigo continuaria no ar |
| `next start` direto                      | Definir `NEXT_MANUAL_SIG_HANDLE=1` no ambiente                                                                          |

## O orquestrador precisa esperar mais que o app

Se o prazo dele for menor que `SHUTDOWN_TIMEOUT_SECONDS`, o processo é morto no meio do trabalho.

| Orquestrador   | Padrão dele | Configuração                                               |
| -------------- | ----------- | ---------------------------------------------------------- |
| Docker Compose | 10 s        | `stop_grace_period: 30s` (já em `docker-compose.app.yaml`) |
| `docker run`   | 10 s        | `--stop-timeout 30`                                        |
| Kubernetes     | 30 s        | `terminationGracePeriodSeconds: 30`, contando o `preStop`  |
| systemd        | 90 s        | `TimeoutStopSec`                                           |
| PM2            | 1,6 s       | `kill_timeout: 30000`                                      |

No Kubernetes, um `preStop` com `sleep 5` dá tempo de o balanceador parar de mandar tráfego. Ele consome o mesmo prazo: use `terminationGracePeriodSeconds: 35`.

## O que não é coberto

- `npm run dev`: o Next encerra o servidor em 100 ms, sem esperar o job. O aviso `ERR_SERVER_NOT_RUNNING` no Ctrl+C é esperado.
- Trabalho agendado com `after()` do Next: o app não o espera.
- Com o banco fora do ar, a consulta do worker pode segurar a saída até o limite.
- Resposta em partes (IA) termina antes da saída se couber no limite; a que não couber é cortada, e quem lê vê a conexão cair. Conexão que não termina (WebSocket) segura a saída até o limite.
- Os jobs de cron são processos separados (`scripts/cron/`).
