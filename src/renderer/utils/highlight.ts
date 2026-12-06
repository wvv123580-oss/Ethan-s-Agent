import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import go from 'highlight.js/lib/languages/go'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import markdown from 'highlight.js/lib/languages/markdown'
import powershell from 'highlight.js/lib/languages/powershell'
import python from 'highlight.js/lib/languages/python'
import rust from 'highlight.js/lib/languages/rust'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('python', python)
hljs.registerLanguage('json', json)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('powershell', powershell)
hljs.registerLanguage('css', css)
hljs.registerLanguage('xml', xml)
hljs.registerLanguage('markdown', markdown)
hljs.registerLanguage('sql', sql)
hljs.registerLanguage('rust', rust)
hljs.registerLanguage('go', go)
hljs.registerLanguage('yaml', yaml)
hljs.registerLanguage('diff', diff)

const LANG_ALIASES: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  pwsh: 'powershell',
  html: 'xml',
  htm: 'xml',
  svg: 'xml',
  vue: 'xml',
  md: 'markdown',
  mdx: 'markdown',
  yml: 'yaml',
  rs: 'rust',
  patch: 'diff'
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function normalizeLang(lang?: string): string | undefined {
  if (!lang) return undefined
  const clean = lang.trim().toLowerCase().replace(/^language-/, '')
  if (!clean) return undefined
  const mapped = LANG_ALIASES[clean] ?? clean
  return hljs.getLanguage(mapped) ? mapped : undefined
}

export function detectLangFromPath(filePath?: string): string | undefined {
  if (!filePath) return undefined
  const ext = filePath.split('.').pop()?.toLowerCase()
  return normalizeLang(ext)
}

const PLAIN_LANGS = new Set(['text', 'txt', 'plaintext', 'plain', 'none', 'raw'])

export function highlightCode(code: string, lang?: string): string {
  const clean = lang?.trim().toLowerCase().replace(/^language-/, '')
  if (clean && PLAIN_LANGS.has(clean)) {
    return escapeHtml(code)
  }
  const normalized = normalizeLang(lang)
  try {
    if (normalized) {
      return hljs.highlight(code, { language: normalized, ignoreIllegals: true }).value
    }
    if (!clean && code.length <= 4000) {
      const auto = hljs.highlightAuto(code)
      if (auto.relevance >= 4) {
        return auto.value
      }
    }
  } catch {
    // Fallback to escaped plaintext below
  }
  return escapeHtml(code)
}
