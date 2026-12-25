# Proxy na frente do app

O app precisa de um proxy HTTPS na frente (nginx, Caddy, Cloudflare, App Platform) e **não** deve ficar exposto direto na internet. O limite de tentativas de login e a auditoria usam o IP do visitante, que o app só conhece por cabeçalho; quem fala direto com o Node preenche o cabeçalho que quiser.

## De onde vem o IP

| `TRUSTED_PROXY` | Quando usar                                                                 | O app lê                                                   |
| --------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `none` (padrão) | nginx, Caddy ou outro proxy seu, com ou sem CDN antes dele                  | último endereço do `X-Forwarded-For`                       |
| `cloudflare`    | a Cloudflare fala direto com o app (Tunnel) ou por um proxy que não a trata | `CF-Connecting-IP`; sem ele, o último do `X-Forwarded-For` |
| `digitalocean`  | App Platform da DigitalOcean                                                | `DO-Connecting-IP`; sem ele, o último do `X-Forwarded-For` |

`X-Real-IP` e os primeiros endereços do `X-Forwarded-For` são sempre ignorados. Outro valor na variável impede o app de iniciar.

**`cloudflare` e `digitalocean` só são seguros se ninguém alcançar o app por fora dessa rede.** Se o servidor aceita conexão direta na porta 443, o visitante pula a CDN e forja o cabeçalho. Use o Tunnel, um firewall que só libere os endereços da CDN, ou o nginx abaixo com `none`.

## nginx

Exemplo pronto em [`deploy/nginx/app.conf.example`](../../deploy/nginx/app.conf.example). O que importa nele:

- `X-Forwarded-For` é **sobrescrito** com `$remote_addr`. Sem essa linha, o nginx repassa o que o visitante mandou.
- Os cabeçalhos de CDN são apagados.
- Com a Cloudflare na frente, `set_real_ip_from` faz o nginx aceitar o IP informado só pelos endereços dela.

```bash
sudo nginx -t && sudo nginx -s reload
```

## IPv6

Quem tem IPv6 costuma receber uma rede /64 inteira e pode trocar de endereço a cada requisição. O limite conta por /64; a auditoria guarda o endereço completo.

## Conferir

De fora do servidor, repita um login errado com um IP inventado a cada vez. A sexta tentativa precisa responder 429:

```bash
for i in 1 2 3 4 5 6; do
  curl -s -o /dev/null -w '%{http_code}\n' https://app.example.com/api/v1/auth/login \
    -H 'Origin: https://app.example.com' -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: 198.51.100.$i" -H "CF-Connecting-IP: 198.51.100.$i" -H "X-Real-IP: 198.51.100.$i" \
    -d '{"identifier":"teste-de-limite","password":"Senha-errada-123"}'
done
```
