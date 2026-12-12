import React, { useState } from 'react'
import { ArrowClockwise, CaretRight, Check, Copy, WarningCircle, X } from '@phosphor-icons/react'
import type { GoogleRpcError } from '../../../shared/types/errors'

interface GoogleErrorCardProps {
  error: GoogleRpcError
  onDismiss?: () => void
  onRetry?: () => void
  retryLabel?: string
  compact?: boolean
}

export const GoogleErrorCard: React.FC<GoogleErrorCardProps> = ({
  error,
  onDismiss,
  onRetry,
  retryLabel = '重试',
  compact = false
}) => {
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)

  const diagnosticJson = JSON.stringify(
    {
      error: {
        code: error.code,
        status: error.status,
        message: error.message,
        source: error.source,
        ...(error.details ? { details: error.details } : {}),
        timestamp: new Date(error.timestamp).toISOString()
      }
    },
    null,
    2
  )

  const handleCopy = (): void => {
    void navigator.clipboard.writeText(diagnosticJson)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div
      className={`ea-error-shake lg-toast-enter rounded-xl border overflow-hidden text-xs ${
        compact ? 'p-3' : 'p-3.5'
      }`}
      style={{
        background: 'var(--lg-content-surface)',
        borderColor: '#FECACA',
        borderLeftWidth: '3px',
        borderLeftColor: '#DC2626'
      }}
      role="alert"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <WarningCircle
            size={15}
            weight="fill"
            className="shrink-0 mt-0.5"
            style={{ color: '#DC2626' }}
            aria-hidden="true"
          />
          <div className="space-y-1 min-w-0">
            <div className="font-semibold leading-relaxed" style={{ color: '#111111' }}>
              {error.message}
            </div>
            {error.hint && (
              <div className="leading-relaxed" style={{ color: 'var(--lg-text-secondary)' }}>
                {error.hint}
              </div>
            )}
          </div>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="ea-focus lg-interactive w-6 h-6 rounded-md flex items-center justify-center cursor-pointer hover:bg-zinc-100 shrink-0"
            style={{ color: 'var(--lg-text-muted)' }}
            aria-label="关闭提示"
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 pl-5">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="ea-focus flex items-center gap-1 cursor-pointer hover:underline"
          style={{ color: 'var(--lg-text-muted)' }}
        >
          <CaretRight
            size={11}
            className={`transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
          <span>
            {expanded ? '收起技术详情' : `查看技术详情 (${error.status} · ${error.code})`}
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="ea-focus lg-interactive h-6 px-2.5 rounded-md border bg-white flex items-center gap-1 font-medium cursor-pointer hover:bg-zinc-50"
              style={{
                borderColor: 'var(--lg-border-strong)',
                color: '#111111'
              }}
            >
              <ArrowClockwise size={11} aria-hidden="true" />
              <span>{retryLabel}</span>
            </button>
          )}
          {expanded && (
            <button
              type="button"
              onClick={handleCopy}
              className="ea-focus lg-interactive h-6 px-2 rounded border bg-white flex items-center gap-1 cursor-pointer hover:bg-zinc-50"
              style={{
                borderColor: 'var(--lg-border-hairline)',
                color: copied ? 'var(--lg-success)' : 'var(--lg-text-secondary)'
              }}
            >
              {copied ? <Check size={11} weight="bold" /> : <Copy size={11} />}
              <span>{copied ? '已复制' : '复制诊断信息'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="lg-accordion" data-open={expanded}>
        <div className="lg-accordion-inner">
          <pre
            className="mt-2 ml-5 p-2.5 rounded-lg border ea-mono text-xs overflow-x-auto ea-scroll"
            style={{
              background: '#FAFAFA',
              borderColor: 'var(--lg-border-hairline)',
              color: '#3F3F46'
            }}
          >
            {diagnosticJson}
          </pre>
        </div>
      </div>
    </div>
  )
}
