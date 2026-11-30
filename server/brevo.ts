/** Minimal Brevo REST client used by the Vercel function and dev middleware. */

export interface EmailSender {
  name: string
  email: string
}

/** Parses `BREVO_FROM_EMAIL` into the name/email pair Brevo expects. */
export function resolveSender(value?: string | null, fallbackName = 'Studdi'): EmailSender {
  const trimmed = value?.trim().replace(/^["']|["']$/g, '') ?? ''
  if (!trimmed) return { name: fallbackName, email: 'studdi.official@gmail.com' }

  const match = /^\s*([^<>]*?)\s*<([^<>]+)>\s*$/.exec(trimmed)
  const email = (match ? match[2] : trimmed).trim()
  const name = (match?.[1]?.trim() || fallbackName)

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(
      `BREVO_FROM_EMAIL must look like "name@example.com" or "Studdi <name@example.com>". Received: "${trimmed.slice(0, 80)}"`,
    )
  }
  return { name, email }
}

export interface EmailMessage {
  to: string
  toName?: string
  subject: string
  html: string
}

export async function sendEmail(
  message: EmailMessage,
  apiKey: string,
  sender: EmailSender,
): Promise<void> {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender,
      to: [{ email: message.to, name: message.toName || message.to }],
      subject: message.subject,
      htmlContent: message.html,
    }),
    signal: AbortSignal.timeout(30_000),
  })

  const data = (await response.json().catch(() => ({}))) as { message?: string }
  if (!response.ok) {
    throw new Error(data.message ?? `Brevo returned HTTP ${response.status}.`)
  }
}

export function verificationEmail(name: string, link: string): string {
  return `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#101728">
      <h1 style="font-size:24px;margin:0 0 16px">Verify your Studdi account</h1>
      <p style="font-size:15px;line-height:1.6">Hi ${escapeHtml(name || 'there')},</p>
      <p style="font-size:15px;line-height:1.6">
        Confirm your email address to start reviewing for your board exam.
      </p>
      <p style="margin:28px 0">
        <a href="${escapeHtml(link)}"
           style="background:#4f46e5;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:600">
          Verify email
        </a>
      </p>
      <p style="font-size:13px;color:#66738c;line-height:1.6">
        If the button doesn't work, copy this link into your browser:<br />
        ${escapeHtml(link)}
      </p>
      <p style="font-size:13px;color:#66738c">If you didn't create this account, you can ignore this email.</p>
    </div>
  `.trim()
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
