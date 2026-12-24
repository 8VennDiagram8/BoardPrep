import katex from 'katex'
import 'katex/dist/katex.min.css'
import { MathfieldElement } from 'mathlive'
import { evaluate } from 'mathjs'
import { Check, Clipboard, Eraser, Eye, Keyboard, Redo2, Sigma, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '../lib/utils'

MathfieldElement.fontsDirectory = '/mathlive/fonts'
MathfieldElement.soundsDirectory = '/mathlive/sounds'

interface ToolbarItem {
  label: string
  latex: string
}

export const GREEK_ITEMS: ToolbarItem[] = [
  { label: 'α', latex: '\\alpha' }, { label: 'β', latex: '\\beta' },
  { label: 'γ', latex: '\\gamma' }, { label: 'δ', latex: '\\delta' },
  { label: 'ε', latex: '\\epsilon' }, { label: 'ζ', latex: '\\zeta' },
  { label: 'η', latex: '\\eta' }, { label: 'θ', latex: '\\theta' },
  { label: 'ι', latex: '\\iota' }, { label: 'κ', latex: '\\kappa' },
  { label: 'λ', latex: '\\lambda' }, { label: 'μ', latex: '\\mu' },
  { label: 'ν', latex: '\\nu' }, { label: 'ξ', latex: '\\xi' },
  { label: 'π', latex: '\\pi' }, { label: 'ρ', latex: '\\rho' },
  { label: 'σ', latex: '\\sigma' }, { label: 'τ', latex: '\\tau' },
  { label: 'υ', latex: '\\upsilon' }, { label: 'φ', latex: '\\phi' },
  { label: 'χ', latex: '\\chi' }, { label: 'ψ', latex: '\\psi' },
  { label: 'ω', latex: '\\omega' },
  { label: 'Γ', latex: '\\Gamma' }, { label: 'Δ', latex: '\\Delta' },
  { label: 'Θ', latex: '\\Theta' }, { label: 'Λ', latex: '\\Lambda' },
  { label: 'Ξ', latex: '\\Xi' }, { label: 'Π', latex: '\\Pi' },
  { label: 'Σ', latex: '\\Sigma' }, { label: 'Φ', latex: '\\Phi' },
  { label: 'Ψ', latex: '\\Psi' }, { label: 'Ω', latex: '\\Omega' },
]

export const SYMBOL_ITEMS: ToolbarItem[] = [
  { label: '∞', latex: '\\infty' }, { label: '∇', latex: '\\nabla' },
  { label: '∂', latex: '\\partial' }, { label: '∝', latex: '\\propto' },
  { label: '±', latex: '\\pm' }, { label: '∓', latex: '\\mp' },
  { label: '×', latex: '\\times' }, { label: '÷', latex: '\\div' },
  { label: '≤', latex: '\\le' }, { label: '≥', latex: '\\ge' },
  { label: '≠', latex: '\\ne' }, { label: '≈', latex: '\\approx' },
  { label: '≡', latex: '\\equiv' }, { label: '∼', latex: '\\sim' },
  { label: '≪', latex: '\\ll' }, { label: '≫', latex: '\\gg' },
  { label: '∈', latex: '\\in' }, { label: '∉', latex: '\\notin' },
  { label: '⊂', latex: '\\subset' }, { label: '⊃', latex: '\\supset' },
  { label: '⊆', latex: '\\subseteq' }, { label: '⊇', latex: '\\supseteq' },
  { label: '∪', latex: '\\cup' }, { label: '∩', latex: '\\cap' },
  { label: '∅', latex: '\\emptyset' }, { label: '∀', latex: '\\forall' },
  { label: '∃', latex: '\\exists' }, { label: '∴', latex: '\\therefore' },
  { label: '∠', latex: '\\angle' }, { label: '⊥', latex: '\\perp' },
  { label: '∥', latex: '\\parallel' }, { label: '°', latex: '^\\circ' },
  { label: 'ℓ', latex: '\\ell' }, { label: 'ℏ', latex: '\\hbar' },
  { label: 'ℝ', latex: '\\mathbb{R}' }, { label: 'ℂ', latex: '\\mathbb{C}' },
  { label: 'ℤ', latex: '\\mathbb{Z}' }, { label: 'ℕ', latex: '\\mathbb{N}' },
]

const TOOLBAR: Array<{ category: string; items: ToolbarItem[] }> = [
  {
    category: 'Fractions',
    items: [
      { label: 'a⁄b', latex: '\\frac{#0}{#1}' },
      { label: '¹⁄₂', latex: '\\dfrac{1}{2}' },
      { label: 'ⁿ⁄ᵈ', latex: '\\tfrac{#0}{#1}' },
    ],
  },
  {
    category: 'Scripts',
    items: [
      { label: 'xⁿ', latex: '#0^{#1}' },
      { label: 'xₙ', latex: '#0_{#1}' },
      { label: 'xₙⁿ', latex: '#0_{#1}^{#2}' },
      { label: 'eˣ', latex: 'e^{#0}' },
    ],
  },
  {
    category: 'Radicals',
    items: [
      { label: '√', latex: '\\sqrt{#0}' },
      { label: 'ⁿ√', latex: '\\sqrt[#0]{#1}' },
    ],
  },
  {
    category: 'Integrals',
    items: [
      { label: '∫', latex: '\\int' },
      { label: '∫ₐᵇ', latex: '\\int_{#0}^{#1}#2' },
      { label: '∬', latex: '\\iint' },
      { label: '∮', latex: '\\oint' },
    ],
  },
  {
    category: 'Large Operators',
    items: [
      { label: 'Σ', latex: '\\sum_{#0}^{#1}#2' },
      { label: 'Π', latex: '\\prod_{#0}^{#1}#2' },
      { label: '⋃', latex: '\\bigcup_{#0}^{#1}#2' },
      { label: '⋂', latex: '\\bigcap_{#0}^{#1}#2' },
    ],
  },
  {
    category: 'Brackets',
    items: [
      { label: '()', latex: '\\left(#0\\right)' },
      { label: '[]', latex: '\\left[#0\\right]' },
      { label: '{}', latex: '\\left\\{#0\\right\\}' },
      { label: '| |', latex: '\\left|#0\\right|' },
    ],
  },
  {
    category: 'Functions',
    items: [
      { label: 'sin', latex: '\\sin(#0)' },
      { label: 'cos', latex: '\\cos(#0)' },
      { label: 'tan', latex: '\\tan(#0)' },
      { label: 'log', latex: '\\log(#0)' },
      { label: 'ln', latex: '\\ln(#0)' },
      { label: 'exp', latex: '\\exp(#0)' },
    ],
  },
  {
    category: 'Accents',
    items: [
      { label: 'x̂', latex: '\\hat{#0}' },
      { label: 'x̄', latex: '\\bar{#0}' },
      { label: 'x⃗', latex: '\\vec{#0}' },
      { label: 'ẋ', latex: '\\dot{#0}' },
    ],
  },
  {
    category: 'Limits & Logs',
    items: [
      { label: 'lim', latex: '\\lim_{#0\\to#1}#2' },
      { label: 'logₐ', latex: '\\log_{#0}(#1)' },
      { label: '→', latex: '\\to' },
      { label: '∞', latex: '\\infty' },
    ],
  },
  {
    category: 'Operators',
    items: SYMBOL_ITEMS,
  },
  {
    category: 'Matrices',
    items: [
      { label: '[  ]', latex: '\\begin{bmatrix}#0&#1\\\\#2&#3\\end{bmatrix}' },
      { label: '(  )', latex: '\\begin{pmatrix}#0&#1\\\\#2&#3\\end{pmatrix}' },
      { label: '|  |', latex: '\\begin{vmatrix}#0&#1\\\\#2&#3\\end{vmatrix}' },
    ],
  },
  {
    category: 'Greek',
    items: GREEK_ITEMS,
  },
]

const KEYBOARD_GROUPS: Array<{ label: string; keys: ToolbarItem[] }> = [
  {
    label: 'Numbers & operators',
    keys: [
      { label: '7', latex: '7' }, { label: '8', latex: '8' }, { label: '9', latex: '9' },
      { label: '4', latex: '4' }, { label: '5', latex: '5' }, { label: '6', latex: '6' },
      { label: '1', latex: '1' }, { label: '2', latex: '2' }, { label: '3', latex: '3' },
      { label: '0', latex: '0' }, { label: '+', latex: '+' }, { label: '−', latex: '-' },
      { label: '×', latex: '\\times' }, { label: '÷', latex: '\\div' }, { label: '=', latex: '=' },
    ],
  },
  {
    label: 'Structures',
    keys: [
      { label: 'a⁄b', latex: '\\frac{#0}{#1}' },
      { label: 'xⁿ', latex: '^{#0}' },
      { label: 'xₙ', latex: '_{#0}' },
      { label: '√', latex: '\\sqrt{#0}' },
      { label: '∫', latex: '\\int_{#0}^{#1}#2' },
      { label: 'Σ', latex: '\\sum_{#0}^{#1}#2' },
    ],
  },
  {
    label: 'Functions',
    keys: TOOLBAR.find((item) => item.category === 'Functions')!.items,
  },
  { label: 'Greek letters', keys: GREEK_ITEMS },
  { label: 'Math symbols', keys: SYMBOL_ITEMS },
]

/** Converts a subset of LaTeX to a math.js expression (never executes JS). */
function latexToMathJs(latex: string): string {
  return latex
    .replace(/\\dfrac|\\tfrac|\\frac/g, '')
    .replace(/\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\sqrt\{([^{}]*)\}/g, 'sqrt($1)')
    .replace(/\\left|\\right/g, '')
    .replace(/\\times/g, '*').replace(/\\cdot/g, '*').replace(/\\div/g, '/')
    .replace(/\\pi/g, 'pi').replace(/\\theta/g, 'theta').replace(/\\lambda/g, 'lambda')
    .replace(/\\alpha/g, 'alpha').replace(/\\beta/g, 'beta').replace(/\\omega/g, 'omega')
    .replace(/\\sin/g, 'sin').replace(/\\cos/g, 'cos').replace(/\\tan/g, 'tan')
    .replace(/\\log/g, 'log').replace(/\\ln/g, 'log').replace(/\\exp/g, 'exp')
    .replace(/\\infty/g, 'Infinity')
    .replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/≈/g, '==')
    .replace(/[{}]/g, '')
    .trim()
}

interface EquationEditorProps {
  value: string
  onChange: (latex: string) => void
}

/** Full Word-style equation editor powered by MathLive. */
export function EquationEditor({ value, onChange }: EquationEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const fieldRef = useRef<MathfieldElement | null>(null)
  const [latex, setLatex] = useState(value)
  const [category, setCategory] = useState(TOOLBAR[0].category)
  const [showKeyboard, setShowKeyboard] = useState(false)
  const [showSource, setShowSource] = useState(false)
  const [variables, setVariables] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const field = new MathfieldElement()
    field.value = value || ''
    field.setAttribute('math-virtual-keyboard-policy', 'manual')
    field.setAttribute('placeholder', 'Type an equation… e.g. \\frac{1}{2} or x^2')
    field.style.width = '100%'
    field.style.minHeight = '7rem'
    field.style.fontSize = '1.25rem'
    field.style.padding = '1rem'
    field.style.borderRadius = '0.75rem'
    field.style.border = '1px solid var(--line)'
    field.style.background = 'var(--surface-2)'
    field.style.color = 'var(--ink)'

    const onInput = () => {
      const next = field.value
      setLatex(next)
      onChange(next)
    }
    field.addEventListener('input', onInput)
    container.appendChild(field)
    fieldRef.current = field

    return () => {
      field.removeEventListener('input', onInput)
      field.remove()
      fieldRef.current = null
    }
  }, [])

  useEffect(() => {
    if (fieldRef.current && fieldRef.current.value !== value) {
      fieldRef.current.value = value || ''
      setLatex(value || '')
    }
  }, [value])

  function insert(item: ToolbarItem) {
    fieldRef.current?.insert(item.latex)
    fieldRef.current?.focus()
  }

  function runCommand(command: 'undo' | 'redo' | 'showVirtualKeyboard' | 'hideVirtualKeyboard') {
    fieldRef.current?.executeCommand(command)
    fieldRef.current?.focus()
  }

  async function copyLatex() {
    try {
      await navigator.clipboard.writeText(latex)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  function evaluateExpression() {
    setResult(null)
    if (!latex.trim()) return
    try {
      const scope: Record<string, unknown> = {}
      for (const pair of variables.split(',')) {
        const [name, rawValue] = pair.split('=').map((part) => part.trim())
        if (name && rawValue) evaluate(`${name}=${rawValue}`, scope)
      }
      const expression = latexToMathJs(latex)
      const value = evaluate(expression, scope)
      setResult(typeof value === 'number' ? String(value) : String(value))
    } catch (error) {
      setResult(error instanceof Error ? error.message : 'Could not evaluate this expression.')
    }
  }

  const preview = (() => {
    if (!latex.trim()) return ''
    try {
      return katex.renderToString(latex, { throwOnError: false, displayMode: true })
    } catch {
      return ''
    }
  })()

  const activeItems = TOOLBAR.find((item) => item.category === category)?.items ?? []

  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface">
      <div className="border-b border-line bg-surface-2 px-3 py-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Sigma size={16} className="text-brand-600" />
            <span className="text-xs font-bold">Equation editor</span>
          </div>
          <div className="flex flex-wrap items-center gap-1 sm:ml-auto">
            <button type="button" className="btn btn-ghost !px-2 !py-1 !text-xs" onClick={() => runCommand('undo')} title="Undo">
              <Undo2 size={14} />
            </button>
            <button type="button" className="btn btn-ghost !px-2 !py-1 !text-xs" onClick={() => runCommand('redo')} title="Redo">
              <Redo2 size={14} />
            </button>
            <button
              type="button"
              className={cn('btn btn-ghost !px-2 !py-1 !text-xs', showKeyboard && 'text-brand-600')}
              onClick={() => {
                const next = !showKeyboard
                setShowKeyboard(next)
                runCommand(next ? 'showVirtualKeyboard' : 'hideVirtualKeyboard')
              }}
              title="Virtual keyboard"
            >
              <Keyboard size={14} /> Keyboard
            </button>
            <button
              type="button"
              className={cn('btn btn-ghost !px-2 !py-1 !text-xs', showSource && 'text-brand-600')}
              onClick={() => setShowSource((current) => !current)}
              title="LaTeX source"
            >
              <Eye size={14} /> LaTeX
            </button>
            <button type="button" className="btn btn-ghost !px-2 !py-1 !text-xs" onClick={() => void copyLatex()} title="Copy LaTeX">
              {copied ? <Check size={14} /> : <Clipboard size={14} />} Copy
            </button>
            <button
              type="button"
              className="btn btn-ghost !px-2 !py-1 !text-xs"
              onClick={() => {
                if (fieldRef.current) fieldRef.current.value = ''
                setLatex('')
                onChange('')
              }}
              title="Clear equation"
            >
              <Eraser size={14} /> Clear
            </button>
          </div>
        </div>
      </div>

      <div className="border-b border-line px-3 py-2">
        <div className="scrollbar-thin flex gap-1 overflow-x-auto pb-1">
          {TOOLBAR.map((item) => (
            <button
              key={item.category}
              type="button"
              onClick={() => setCategory(item.category)}
              className={cn(
                'shrink-0 rounded-lg px-2 py-1 text-[0.7rem] font-semibold transition',
                category === item.category
                  ? 'bg-brand-600 text-white'
                  : 'bg-surface-2 text-muted hover:text-ink',
              )}
            >
              {item.category}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {activeItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => insert(item)}
              className="min-w-8 rounded-md border border-line bg-surface-2 px-2 py-1 font-serif text-sm hover:border-brand-400"
              title={`Insert ${category}: ${item.label}`}
            >
              <span dangerouslySetInnerHTML={{ __html: katex.renderToString(item.latex.replace(/#\d/g, 'x'), { throwOnError: false }) }} />
            </button>
          ))}
        </div>
      </div>

      <div className="p-3">
        <div ref={containerRef} />
        {showSource && (
          <textarea
            className="input mt-2 min-h-20 font-mono text-xs"
            value={latex}
            onChange={(event) => {
              const next = event.target.value
              setLatex(next)
              if (fieldRef.current) fieldRef.current.value = next
              onChange(next)
            }}
            placeholder="LaTeX source, e.g. \\frac{1}{2}"
          />
        )}
      </div>

      {showKeyboard && (
        <div className="border-t border-line bg-surface-2 p-3">
          <p className="mb-2 text-[0.7rem] font-semibold text-muted">
            Built-in MathLive keyboard is open. You can also use the keys below.
          </p>
          <div className="space-y-3">
            {KEYBOARD_GROUPS.map((group) => (
              <div key={group.label}>
                <p className="mb-1 text-[0.65rem] font-bold uppercase tracking-wide text-muted">{group.label}</p>
                <div className="flex flex-wrap gap-1">
                  {group.keys.map((key) => (
                    <button
                      key={`${group.label}-${key.label}`}
                      type="button"
                      onClick={() => insert(key)}
                      className="min-w-8 rounded-md border border-line bg-surface px-2 py-1 font-serif text-sm hover:border-brand-400"
                    >
                      {key.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-3 border-t border-line bg-surface-2 p-3 md:grid-cols-2">
        <div>
          <p className="mb-1 text-[0.65rem] font-bold uppercase tracking-wide text-muted">Preview</p>
          <div
            className="min-h-20 overflow-x-auto rounded-lg border border-line bg-surface p-3 text-center"
            dangerouslySetInnerHTML={{ __html: preview || '<span class="text-xs text-muted">Nothing to preview yet.</span>' }}
          />
        </div>
        <div>
          <p className="mb-1 text-[0.65rem] font-bold uppercase tracking-wide text-muted">Evaluate</p>
          <div className="flex gap-2">
            <input
              className="input !py-1.5 !text-xs"
              value={variables}
              onChange={(event) => setVariables(event.target.value)}
              placeholder="Variables: x=2, y=3"
            />
            <button type="button" className="btn btn-secondary !px-3 !py-1.5 !text-xs" onClick={evaluateExpression}>
              Run
            </button>
          </div>
          {result !== null && (
            <p className="mt-2 rounded-lg bg-surface p-2 font-mono text-xs">= {result}</p>
          )}
          <p className="mt-1 text-[0.65rem] text-muted">Expressions are evaluated with math.js, never executed as JavaScript.</p>
        </div>
      </div>
    </div>
  )
}
