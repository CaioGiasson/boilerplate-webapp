# Backup e restauração do banco

Copia o banco da `DATABASE_URL` para um arquivo compactado e o traz de volta. Precisa do Docker ou das [MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/) instaladas na máquina que roda o comando.

O arquivo **não** inclui as imagens (ficam no Spaces) nem os segredos do `.env`. Guarde a `TWO_FACTOR_ENCRYPTION_KEY` à parte: sem ela, o 2FA que está no backup não funciona.

## Fazer o backup

```bash
npm run db:backup
npm run db:backup -- --out=/caminho/arquivo.archive.gz
```

Grava em `backups/`, fora do Git e da imagem Docker. O comando só lê o banco. Escritas feitas durante a cópia podem ficar de fora: para uma cópia exata, faça com o app parado.

**O arquivo tem dados pessoais e não é cifrado.** Guarde em lugar restrito, cifrado, e defina por quanto tempo fica: ele não segue a [política de retenção](retention.md) do app.

Não há agendamento. Em produção, use o backup do provedor do banco ou rode o comando no agendador do servidor, enviando o arquivo para fora da máquina.

## Restaurar

**Pare o app antes**, com o worker de jobs: o que ele gravar durante a restauração se mistura ao backup ou a interrompe.

```bash
npm run db:restore -- backups/app-2026-01-31T12-00-00.archive.gz
npm run db:restore -- backups/app-2026-01-31T12-00-00.archive.gz --confirm=app
```

Sem `--confirm`, o comando só mostra o arquivo, o servidor e o banco de destino. Para restaurar, `--confirm` leva o **nome do banco de destino**.

- Cada coleção do arquivo é apagada e recriada, com os índices. Coleção que só existe no destino fica como está.
- O destino é sempre a `DATABASE_URL`, mesmo que o backup tenha vindo de um banco com outro nome.
- A restauração para no primeiro erro. Nesse caso o banco fica incompleto: rode de novo. Faça antes um backup do estado atual.

### Depois de restaurar

Com o app parado, antes de abrir para as pessoas:

1. **Troque o `JWT_SECRET`.** A lista de sessões encerradas voltou no tempo: um acesso revogado depois do backup valeria de novo. Todos precisam entrar outra vez.
2. **Refaça as exclusões de conta** pedidas depois do backup: essas contas voltaram. As que o app apagou de vez depois dele voltam em quarentena e saem com `npm run cron -- retention-purge --confirm`. Rode antes com `--dry-run`: o comando também apaga imagens do Spaces, que não estão no backup.
3. Rode `npm run prisma:push` se o código é mais novo que o backup.
4. **Confira os admins e o 2FA.** Trocas de senha e de papel feitas depois do backup se perderam, o 2FA ativado depois dele sumiu e os códigos de recuperação usados voltaram a valer.
5. **Confira a fila** com `npm run jobs:status`: um job que estava pendente no backup, como um envio de e-mail, roda de novo ao abrir o app.

Teste a restauração de vez em quando num banco separado: troque o nome do banco na `DATABASE_URL` do `.env`, por exemplo para `teste`, rode com `--confirm=teste` e desfaça a troca.
