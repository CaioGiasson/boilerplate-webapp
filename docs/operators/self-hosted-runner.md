# Runner próprio

Faz a [release](release.md), e outros workflows que você criar, rodar num PC seu, sem gastar minutos do GitHub. **Só em repositório privado:** quem abre uma PR executa código nesse computador, e num repositório público qualquer pessoa pode abrir uma. Público não precisa: nele o `ubuntu-latest` não gasta minutos.

## Instalar

Num PC com Windows e WSL, no Git Bash, a partir de um clone do repositório:

```bash
bash scripts/release/install-runner.sh
```

O script cria um Linux separado no WSL, com Docker próprio, pede o código de cadastro (vale 1 hora) e abre a página onde copiá-lo. Ele recusa repositório público e pode ser rodado de novo sem estragar nada. As opções e como desfazer estão no começo do arquivo.

**Um cadastro por repositório.** Para o segundo projeto no mesmo PC, rode com o nome dele: `install-runner.sh dono/outro`. Ele usa o mesmo Linux. Se o PC já tem um Linux de runner com outro nome, informe-o em `RUNNER_DISTRO`, para não criar um segundo.

Depois, em Settings > Secrets and variables > Actions > Variables, crie `RUNNER` com `self-hosted`. Todos os workflows passam a usá-lo; apagar a variável volta para o `ubuntu-latest`.

Em servidor ou PC com Linux, siga o [guia do GitHub](https://docs.github.com/actions/hosting-your-own-runners) e instale Docker com buildx e compose, só para o runner: os jobs apagam containers e imagens. A variável é a mesma.

## O que saber

- **O PC precisa estar ligado, acordado e com a sessão aberta.** Fora disso, o job espera na fila por até 24 horas.
- **Cada runner roda um job por vez**, e todos dividem o mesmo Docker. O ensaio da release usa portas e nomes fixos: com mais de um runner no mesmo PC, o segundo ao mesmo tempo é recusado sem mexer no primeiro, e "Re-run failed jobs" resolve.
- **O disco persiste.** Uma limpeza semanal apaga imagens e cache do Docker sem uso há mais de 7 dias. Deixe uns 15 GB livres.
- **Os jobs têm Docker e `sudo`** nesse Linux: não rode código em que você não confia.
- **Nunca cadastre a VM de produção como runner.**
- Se o repositório virar público, remova o runner **antes**.

## Conferir

O estado aparece em Settings > Actions > Runners. No PC, com o nome do Linux que o script criou:

```bash
wsl -d github-runner -u root systemctl status "actions.runner.*"
wsl -d github-runner docker ps
```
