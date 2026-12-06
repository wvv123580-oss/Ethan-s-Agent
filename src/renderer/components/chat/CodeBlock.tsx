import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy } from '@phosphor-icons/react'
import { highlightCode } from '../../utils/highlight'

interface CodeBlockProps {
  code: string
  language?: string
}

export const CodeBlock: React.FC<CodeBlockProps> = ({ code, language }) => {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  const highlightedHtml = useMemo(() => highlightCode(code, language), [code, language])
  const displayLang = language?.trim() || 'code'

  const handleCopy = (): void => {
    void navigator.clipboard.writeText(code)
    setCopied(true)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div
      className="my-2.5 rounded-xl border overflow-hidden"
      style={{
        background: 'var(--lg-content-subtle)',
        borderColor: 'var(--lg-border-hairline)'
      }}
    >
      <div
        className="flex items-center justify-between px-3 py-1.5 border-b text-xs"
        style={{
          background: 'var(--lg-content-subtle)',
          borderColor: 'var(--lg-border-hairline)'
        }}
      >
        <span
          className="ea-mono font-medium uppercase tracking-wide text-xs"
          style={{ color: 'var(--lg-text-muted)' }}
        >
          {displayLang}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="ea-focus lg-interactive flex items-center gap-1 px-2 py-0.5 rounded-full cursor-pointer hover:bg-orange-50/70"
          style={{ color: copied ? 'var(--lg-success)' : 'var(--lg-text-secondary)' }}
          aria-label="复制代码"
        >
          {copied ? (
            <Check size={12} weight="bold" aria-hidden="true" />
          ) : (
            <Copy size={12} aria-hidden="true" />
          )}
          <span>{copied ? '已复制' : '复制代码'}</span>
        </button>
      </div>

      <pre
        className="p-3.5 overflow-x-auto ea-scroll ea-mono text-xs leading-relaxed"
        style={{ background: 'var(--lg-content-surface)', color: 'var(--lg-text-primary)' }}
      >
        <code
          className="hljs"
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      </pre>
    </div>
  )
}
