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
  const stripped = inner
    .replace(/\_\{[^{}]*\}|\^[A-Za-z0-9+\-]*\}?/g, '')
    .replace(/_[A-Za-z0-9]+/g, '')
    .replace(/[{}()]/g, '')
  return /^[0-9A-Za-zπθλρτΩμφΔ]+$/.test(stripped) && stripped.trim().length > 0
}

/** Drop parentheses around single terms: (I^{2})R -> I^{2}R; keep (a + b)^{2}. */
function stripRedundantParens(text: string): string {
  let result = text
  for (let pass = 0; pass < 5; pass += 1) {
    let changed = false
    result = result.replace(/\(([^()]+)\)/g, (match, inner: string, offset: number, full: string) => {
      const before = full.slice(0, offset).trimEnd()
      // Keep function arguments such as V_{c}(t) or f(x).
      if (/[A-Za-z0-9}]$/.test(before) && /^[A-Za-zπθλρτΩμφΔ]$/.test(inner.trim())) return match
      if (isSimpleTerm(inner)) {
        changed = true
        // Implicit multiplication: R_{D}(2R_{D}) -> R_{D} \times 2R_{D}.
        return /[A-Za-z0-9}]$/.test(before) && /^\d/.test(inner.trim())
          ? ` \\times ${inner.trim()}`
          : inner
      }
      return match
    })
    if (!changed) break
  }
  return result
}

/** Extract the trailing factor before a top-level '/' (balanced-paren aware). */
function trailingFactor(input: string): { factor: string; start: number } {
  let end = input.length
  while (end > 0 && input[end - 1] === ' ') end -= 1
  let depth = 0
  let index = end - 1
  for (; index >= 0; index -= 1) {
    const ch = input[index]
    if (ch === ')' || ch === '}') depth += 1
    else if (ch === '(' || ch === '{') {
      if (depth === 0) break
      depth -= 1
    } else if (depth === 0 && (ch === '=' || ch === '+' || ch === '-' || ch === ' ' || ch === '/' || (ch === '\\' && input.slice(index).startsWith('\\times')))) {
      break
    }
  }
  let start = index + 1
  while (start < end && input[start] === ' ') start += 1
  return { factor: input.slice(start, end), start }
}

/** Extract the leading factor after a top-level '/' (balanced-paren aware). */
function leadingFactor(input: string): { factor: string; end: number } {
  let start = 0
  while (start < input.length && input[start] === ' ') start += 1
  let depth = 0
  let index = start
  for (; index < input.length; index += 1) {
    const ch = input[index]
    if (ch === '(' || ch === '{') depth += 1
    else if (ch === ')' || ch === '}') {
      if (depth === 0) break
      depth -= 1
    } else if (depth === 0 && (ch === '=' || ch === '+' || ch === '-' || ch === ' ' || ch === '/' || (ch === '\\' && input.slice(index).startsWith('\\times')))) {
      break
    }
  }
  return { factor: input.slice(start, index), end: index }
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
      const left = trailingFactor(result)
      const right = leadingFactor(segments[index])
      if (left.factor && right.factor) {
        result = `${result.slice(0, left.start)}\\frac{${unwrapOuterParens(left.factor)}}{${unwrapOuterParens(right.factor)}}${segments[index].slice(right.end)}`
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

/**
 * Normalise equation captions so every variable/statement sits on its own line.
 * Splits comma- or semicolon-separated "symbol = meaning" lists while keeping
 * commas inside a single statement (e.g. inside units or parentheticals).
 */
export function normalizeEquationCaption(text: string): string {
  const unescaped = text.replace(/\\n/g, '\n').replace(/\r\n/g, '\n')
  const segments: string[] = []
  let depth = 0
  let current = ''
  for (let index = 0; index < unescaped.length; index += 1) {
    const ch = unescaped[index]
    if (ch === '(' || ch === '{') depth += 1
    else if (ch === ')' || ch === '}') depth = Math.max(0, depth - 1)
    if ((ch === ',' || ch === ';') && depth === 0) {
      const rest = unescaped.slice(index + 1).trimStart()
      if (/^(?:where\s+)?[A-Za-zα-ωΑ-Ω][A-Za-z0-9_{}^]*\s*=/.test(rest)) {
        segments.push(current)
        current = ''
        continue
      }
    }
    current += ch
  }
  segments.push(current)
  return segments
    .flatMap((segment) => segment.split('\n'))
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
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
