# Envio direto do navegador ao Spaces

Arquivo grande (PDF, vídeo) vai do navegador para o bucket, sem passar pelo servidor do app. Imagem continua passando por ele, que tira os metadados e gera o thumbnail ([`images.md`](images.md)).

## Ligar

1. Libere o envio no bucket, uma vez por ambiente, com o `.env` dele (`APP_BASE_URL` é a origem liberada):

    ```bash
    npm run spaces:cors -- --dry-run   # mostra as regras que ficariam
    npm run spaces:cors -- --confirm
    ```

    As outras regras de CORS do bucket são mantidas. A chave do Spaces precisa poder alterar a configuração do bucket; se ela só lê e grava objetos, aplique no painel a regra que o `--dry-run` mostra.

2. Agende o `retention-purge` ([`cron.md`](cron.md)). É ele que apaga o que foi enviado e nunca confirmado.

Na demo e no Versity local (`docker compose --profile storage up -d`) vale o mesmo; na demo o CORS já vem liberado.

## Usar

```ts
import { uploadFile } from '@/lib/files-client'

const file = await uploadFile(input.files[0], { onProgress: (sent) => setProgress(sent), signal })
```

`file` traz `id` e `url`. Guarde o `id` no registro da sua entidade: arquivo publicado que ninguém referencia continua ocupando a cota. Para apagar, use `FileManager.deletePublishedByFileId`.

### Vários arquivos

`FileUploader` (`src/components/files/`) traz a área de escolha, a lista com progresso e os botões de cancelar e tentar de novo:

```tsx
<FileUploader onUploaded={(file) => attachToMyRecord(file.id)} />
```

Vão dois arquivos por vez (`UPLOADS_PER_USER`, em `src/constants/uploadLimits.ts`, o mesmo número que o servidor aceita nas rotas de imagem). A falha de um não para os outros. Sair da tela cancela o que não terminou.

Para enviar a uma rota sua, use a fila com outra função: `useUploadQueue(upload)`, em que `upload(file, { onProgress, signal })` devolve uma `Promise`. Rota com `withUploadSlot` pode responder 429 logo depois de um cancelamento: chame-a com `postWhenAllowed`, de `src/lib/files-client.ts`, que espera e repete. E mostre com `UploadList`, do design system.

O boilerplate não tem tela que use o envio; `/ds-components` mostra a lista com envio simulado.

## Como funciona

1. `POST /api/v1/files/uploads` com tipo e tamanho. O servidor confere os dois, reserva o tamanho na cota e devolve uma URL assinada, válida por 15 minutos, que só aceita aquele tipo e aquele tamanho.
2. O navegador envia o arquivo para `pending/…` no bucket.
3. `POST /api/v1/files/uploads/{id}/complete`. O servidor lê o tamanho e os primeiros bytes. Se conferem, copia para o endereço final e publica; senão, **apaga** o arquivo e responde `UPLOAD_REJECTED`. Repetir a confirmação de um arquivo publicado devolve o mesmo resultado.

A URL de envio nunca alcança o endereço final, então o arquivo publicado não pode ser trocado por ela.

| Código                   | Status | Quando                                                          |
| ------------------------ | ------ | --------------------------------------------------------------- |
| `STORAGE_QUOTA_EXCEEDED` | 403    | Não cabe na cota de 1 GiB, somadas as reservas da última hora   |
| `UPLOAD_NOT_RECEIVED`    | 409    | Confirmação antes de o arquivo chegar; pode tentar de novo      |
| `UPLOAD_EXPIRED`         | 409    | Mais de 1 hora entre o pedido e a confirmação                   |
| `UPLOAD_REJECTED`        | 400    | O conteúdo não é do tipo anunciado, ou o tamanho não bate       |
| `STORAGE_REFUSED`        | —      | Só no navegador: o bucket recusou, em geral por URL vencida     |
| `NETWORK`                | —      | Só no navegador: sem conexão, ou CORS do bucket não configurado |

`uploadFile` ainda lança `ABORTED` quando a pessoa cancela. Trate `error.code` antes de chamar `notifyApiError`: para ele, todo 403 é sessão vencida, inclusive o de cota cheia.

Envio que falha ou é cancelado devolve a reserva na hora (`DELETE /api/v1/files/uploads/{id}`, chamado por `uploadFile`); sem conexão, ela sai da cota em 1 hora. São até 60 chamadas por minuto por pessoa, duas por arquivo. Passando disso, `uploadFile` espera o prazo que o servidor informa e continua.

## Tipos aceitos

PDF até 50 MB e MP4 até 200 MB, em `src/constants/directUpload.ts`. Para aceitar outro, acrescente uma entrada com a extensão, o tamanho máximo e `matches`, que reconhece o formato pelos primeiros 16 bytes. Não acrescente HTML nem SVG: podem executar script ao serem abertos. Ajuste também o texto `files.hint`, nos três idiomas.

## Limites

- A cota vale para o que está publicado ou reservado. O que foi enviado e não publicado pode ocupar o bucket até o `retention-purge` passar, depois de 1 dia.
- Se a pessoa cancela no instante da confirmação, ou a conexão cai e não volta durante ela, o arquivo pode ficar publicado sem que a tela receba o `id`. `uploadFile` repete a confirmação duas vezes para reduzir o caso. Ele aparece em `File` como `published`.
- A conferência é do começo do arquivo: garante o tipo, não que o conteúdo seja seguro. Não há antivírus nem moderação.
- Os metadados do arquivo (autor de um PDF, local de um vídeo) são mantidos.
- Todo arquivo sai como download (`Content-Disposition: attachment`).
- Antes de oferecer o envio, confira se a política de privacidade cobre os arquivos que as pessoas vão mandar.
