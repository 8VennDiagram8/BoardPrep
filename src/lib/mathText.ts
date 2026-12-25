/** Escape HTML before inserting user/AI text into a caption. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Remove balanced parentheses that wrap an entire operand (already grouped by \frac braces). */
function unwrapOuterParens(value: string): string {
  let result = value.trim()
  while (result.startsWith('(') && result.endsWith(')')) {
    let depth = 0
    let wrapsAll = true
    for (let index = 0; index < result.length; index += 1) {
      if (result[index] === '(') depth += 1
      if (result[index] === ')') {
        depth -= 1
        if (depth === 0 && index < result.length - 1) {
          wrapsAll = false
          break
        }
      }
    }
    if (!wrapsAll) break
    result = result.slice(1, -1).trim()
  }
  return result
}

/** True when parentheses wrap only a single variable/index/power, so they can be removed. */
function isSimpleTerm(inner: string): boolean {
  const withoutIndices = inner.replace(/[_{}^][A-Za-z0-9+\-/\s]+/g, '')
  return /^[A-Za-z0-9πθλρτΩμφΔΣ∫√]+$/.test(withoutIndices.replace(/\\[a-z]+/g, ''))
}

/** Drop parentheses around single terms: (I^{2})R -> I^{2}R; keep (a + b)^{2}. */
function stripRedundantParens(text: string): string {
  let result = text
  for (let pass = 0; pass < 5; pass += 1) {
    let changed = false
    result = result.replace(/\(([^()]+)\)/g, (match, inner: string, offset: number, full: string) => {
      // Keep function arguments such as V_{c}(t) or f(x).
      if (/[A-Za-z0-9}]$/.test(full.slice(0, offset).trimEnd())) return match
      if (isSimpleTerm(inner)) {
        changed = true
        return inner
      }
      return match
    })
    if (!changed) break
  }
  return result
}

/**
 * Convert friendly plain-Unicode scientific notation into KaTeX-ready LaTeX:
 * - brace multi-character indices: V_final -> V_{final}, X_2 -> X_{2}
 * - stack top-level fractions without redundant parentheses: (V)/(R) -> \frac{V}{R}
 * - use proper LaTeX operators for × ÷ − √ ≈ ≤ ≥
 */
export function braceIndices(text: string): string {
  let out = text
    .replace(/_(\{[^{}]+\}|[A-Za-z0-9]+)/g, (_, token: string) =>
      token.startsWith('{') ? `_${token}` : `_{${token}}`,
    )
    .replace(/\^(\{[^{}]+\}|[A-Za-z0-9+\-−]+)/g, (_, token: string) =>
      token.startsWith('{') ? `^${token}` : `^{${token}}`,
    )
    // Wrap square roots so the radical covers the full radicand.
    .replace(/√\(([^()]+)\)/g, '\\sqrt{$1}')
    .replace(/√([A-Za-z0-9]+)/g, '\\sqrt{$1}')
    .replace(/−/g, '-')
    .replace(/×/g, '\\times ')
    .replace(/÷/g, '\\div ')
    .replace(/≈/g, '\\approx ')
    .replace(/≤/g, '\\leq ')
    .replace(/≥/g, '\\geq ')

  // Split on top-level '/' (outside braces) and stack each fraction.
  const segments: string[] = []
  let depth = 0
  let current = ''
  for (const ch of out) {
    if (ch === '{') depth += 1
    if (ch === '}' && depth > 0) depth -= 1
    if (ch === '/' && depth === 0) {
      segments.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  segments.push(current)

  if (segments.length > 1) {
    let result = segments[0]
    for (let index = 1; index < segments.length; index += 1) {
      const leftMatch = result.match(/(\([^()]*\)|[A-Za-z0-9_{}^\\]+\s*)$/)
      const rightMatch = segments[index].match(/^(\s*\([^()]*\)|[A-Za-z0-9_{}^\\]+)/)
      if (leftMatch && rightMatch) {
        const left = unwrapOuterParens(leftMatch[1])
        const right = unwrapOuterParens(rightMatch[1])
        result = `${result.slice(0, result.length - leftMatch[1].length)}\\frac{${left}}{${right}}${segments[index].slice(rightMatch[1].length)}`
      } else {
        result = `${result}/${segments[index]}`
      }
    }
    // Drop parentheses that wrap a standalone stacked fraction.
    result = result.replace(/\(\s*(\\frac\{[^{}]*\}\{[^{}]*\})\s*\)/g, '$1')
    out = result
  }

  return stripRedundantParens(out)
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
