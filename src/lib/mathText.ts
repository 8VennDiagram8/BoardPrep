/** Escape HTML before inserting user/AI text into a caption. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Wrap unbraced subscripts and superscripts so multi-letter indices stay together.
 * "V_final" -> "V_{final}", "X_2" -> "X_{2}", "e^-t" -> "e^{-t}".
 */
export function braceIndices(text: string): string {
  return text
    .replace(/_(\{[^{}]+\}|[A-Za-z0-9]+)/g, (_, token: string) =>
      token.startsWith('{') ? `_${token}` : `_{${token}}`,
    )
    .replace(/\^(\{[^{}]+\}|[A-Za-z0-9+\-]+)/g, (_, token: string) =>
      token.startsWith('{') ? `^${token}` : `^{${token}}`,
    )
}

/** Render caption text with X_2 -> X<sub>2</sub> and R^2 -> R<sup>2</sup>. */
export function formatCaption(text: string): string {
  const safe = escapeHtml(text)
  return safe
    .replace(/_(\{[^{}]+\}|[A-Za-z0-9]+)/g, (_, token: string) =>
      `<sub>${token.replace(/[{}]/g, '')}</sub>`,
    )
    .replace(/\^(\{[^{}]+\}|[A-Za-z0-9+\-]+)/g, (_, token: string) =>
      `<sup>${token.replace(/[{}]/g, '')}</sup>`,
    )
}
