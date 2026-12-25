/**
 * Uploads ao mesmo tempo por pessoa. O servidor recusa o excedente nas rotas que recebem arquivo, e a fila do navegador
 * (`UploadQueue`) usa o mesmo número.
 */
export const UPLOADS_PER_USER = 2
