import { EMAIL_BRAND } from '@/constants/emailBrand'
import { EMAIL_TEXTS } from '@/constants/emailTexts'
import type { AppLocale } from '@/constants/texts'

export type EmailBlock =
	| { type: 'text'; value: string }
	/** Código para digitar no app, em destaque. */
	| { type: 'code'; value: string }
	/** Botão. O endereço também vai por extenso, para quem não consegue clicar. */
	| { type: 'action'; label: string; url: string }
	/** Link comum, para o que não é a ação principal. */
	| { type: 'link'; label: string; url: string }
	/** Observação em texto menor. */
	| { type: 'note'; value: string }

export type EmailContent = {
	appBaseUrl: string
	locale: AppLocale
	subject: string
	/** Título dentro do e-mail. */
	title: string
	blocks: EmailBlock[]
}

export type RenderedEmail = { subject: string; html: string; text: string }

const { colors, name, logoPath } = EMAIL_BRAND
const FONT = 'font-family:system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif'

/** Modelo único dos e-mails, em HTML e em texto simples. Os valores entram crus: o HTML é escapado aqui. */
export function renderEmail(content: EmailContent): RenderedEmail {
	return { subject: content.subject, html: renderHtml(content), text: renderText(content) }
}

function renderText({ locale, title, blocks }: EmailContent): string {
	const parts = blocks.map((block) => ('url' in block ? `${block.label}:\n${block.url}` : block.value))
	return [title, ...parts, `${name}\n${EMAIL_TEXTS[locale].footer}`].join('\n\n')
}

/**
 * Tabelas e estilo em cada elemento, porque o Gmail descarta boa parte do `<style>`. O Outlook clássico do Windows ignora
 * `max-width` e o `padding` de `<a>` e `<p>`: a largura vai no bloco `mso`, e o espaço interno, no `<td>`.
 */
function renderHtml({ appBaseUrl, locale, subject, title, blocks }: EmailContent): string {
	const texts = EMAIL_TEXTS[locale]
	const preview = blocks.find((block) => block.type === 'text')?.value ?? title
	const logo = logoPath
		? `<img src="${escapeHtml(appBaseUrl.replace(/\/$/, '') + logoPath)}" width="32" height="32" alt="" style="vertical-align:middle;border:0;border-radius:6px;margin-right:10px">`
		: ''

	return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${colors.background}">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${colors.background}">
<tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;${FONT};color:${colors.text}">
<tr><td style="padding:0 0 16px;${FONT};font-size:18px;font-weight:600">${logo}<span style="vertical-align:middle">${escapeHtml(name)}</span></td></tr>
<tr><td bgcolor="${colors.card}" style="${FONT};padding:28px 24px;border:1px solid ${colors.border};border-radius:8px">
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;font-weight:600">${escapeHtml(title)}</h1>
${blocks.map((block) => renderBlock(block, texts.linkFallback)).join('\n')}
</td></tr>
<tr><td style="padding:16px 4px;${FONT};font-size:13px;line-height:1.5;color:${colors.mutedText}">${escapeHtml(texts.footer)}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`
}

function renderBlock(block: EmailBlock, linkFallback: string): string {
	switch (block.type) {
		case 'text':
			return `<p style="margin:0 0 16px;font-size:16px;line-height:1.5">${escapeHtml(block.value)}</p>`
		case 'note':
			return `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:${colors.mutedText}">${escapeHtml(block.value)}</p>`
		case 'code':
			return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr><td align="center" bgcolor="${colors.codeBackground}" style="padding:14px;border-radius:6px;font-family:ui-monospace,Consolas,Menlo,monospace;font-size:26px;font-weight:700;letter-spacing:4px">${escapeHtml(block.value)}</td></tr></table>`
		case 'link':
			return `<p style="margin:0 0 12px;font-size:14px;line-height:1.5"><a href="${escapeHtml(block.url)}" target="_blank" style="color:${colors.button}">${escapeHtml(block.label)}</a></p>`
		case 'action': {
			const url = escapeHtml(block.url)
			return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px"><tr><td bgcolor="${colors.button}" style="padding:12px 20px;border-radius:6px;${FONT}"><a href="${url}" target="_blank" style="font-size:16px;font-weight:600;color:${colors.buttonText};text-decoration:none">${escapeHtml(block.label)}</a></td></tr></table>
<p style="margin:0 0 20px;font-size:13px;line-height:1.5;color:${colors.mutedText};word-break:break-all">${escapeHtml(linkFallback)}<br><a href="${url}" target="_blank" style="color:${colors.button}">${url}</a></p>`
		}
	}
}

function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}
