# ADR-016 — Release à mão e troca de versão em dois slots

- **Status:** Aceito
- **Data:** 2026-12-27

## Contexto

Todo merge publicava a `latest`, e alguém entrava na VM para rodar o `update`. A troca sem interrupção era opcional, e a versão nova recebia visitas só com um teste que não olhava o banco nem o commit. O método também precisa servir a vários projetos, sem que cada um mantenha a própria cópia dos scripts.

## Decisão

- **Release numerada, acionada à mão** (`v1`, `v2`…). Nada dispara sozinho. A `latest` muda por último, e a release só conta como boa quando o site responde com o commit dela. A versão do `package.json` continua à parte: ela recarrega os clientes.
- **A VM busca, ninguém entra nela.** Um timer do systemd confere a `latest` a cada minuto. O GitHub não guarda chave da VM. Nasce desligado, e cada imagem é tentada uma vez só.
- **Dois serviços no compose, `app-a` e `app-b`, trocados pelo nginx da VM.** O arquivo de upstream é a única fonte de verdade sobre o slot em uso.
- **A versão nova só recebe visitas depois de testada** no próprio slot, e a troca é conferida pelo endereço público. Uma falha devolve as visitas.
- **O deploy nunca recria o banco**, faz um backup antes de cada atualização e não renomeia nem apaga dados sem confirmação.
- **Os scripts são iguais em todos os projetos.** O que muda fica em `project.sh`, no repositório, e no `.env`, na VM. A imagem leva esses arquivos, e a VM não precisa do repositório.
- **Runner escolhido por variável** (`RUNNER`), com `ubuntu-latest` como padrão, porque um runner próprio em repositório público executaria código de estranhos.

## Consequências

### Positivas

- No ensaio, com visitas contínuas, nenhum pedido se perde em atualizações, rollbacks e versões recusadas.
- Um projeto novo não edita script nenhum para ir ao ar.

### Negativas / trade-offs

- Dois apps na memória durante a troca.
- Precisa de nginx na máquina e de `sudo` para seis comandos dele. Antes, o proxy podia ser qualquer um.
- Falha da atualização automática não avisa ninguém: aparece no `status` e, na release, no job "No ar".
- Os dois slots ficam na mesma máquina: não protegem contra a perda dela.
- Correção nos scripts comuns é copiada à mão para os projetos que já existem.

## Alternativas consideradas

| Alternativa                             | Por que não                                                              |
| --------------------------------------- | ------------------------------------------------------------------------ |
| Nginx em container, como era o opcional | Mais uma peça e uma pausa ao ligar; o nginx da VM já tem os certificados |
| Action que entra por SSH                | Guarda no GitHub uma chave que dá acesso à VM                            |
| Watchtower                              | Recria o container no lugar, sem os dois slots nem os testes             |
| Docker Swarm ou Kubernetes              | Uma VM pequena, dividida com outros sites                                |

## Referências

- `deploy/vm/`, `.github/workflows/release.yml`, `scripts/smoke-vm.mjs`
- [`vm.md`](../operators/vm.md), [`release.md`](../operators/release.md), [`replicate-deploy.md`](../operators/replicate-deploy.md)
