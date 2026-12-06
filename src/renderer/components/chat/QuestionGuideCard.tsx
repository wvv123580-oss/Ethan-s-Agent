import React, { useEffect, useState } from 'react'
import { Check, PaperPlaneTilt, Sparkle, X } from '@phosphor-icons/react'
import type { ParsedQuestionGuide } from '../../utils/question-guide'

interface QuestionGuideCardProps {
  guide: ParsedQuestionGuide
  messageId: string
  disabled?: boolean
  onSubmit: (answer: string) => void
  onDismiss: () => void
}

export const QuestionGuideCard: React.FC<QuestionGuideCardProps> = ({
  guide,
  messageId,
  disabled = false,
  onSubmit,
  onDismiss
}) => {
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [customInput, setCustomInput] = useState('')

  useEffect(() => {
    setSelectedKeys([])
    setCustomInput('')
  }, [messageId])

  const toggleOption = (key: string): void => {
    if (guide.multiSelect) {
      setSelectedKeys((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      )
    } else {
      setSelectedKeys([key])
    }
  }

  const handleConfirm = (): void => {
    if (disabled) return
    const chosen = guide.options
      .filter((o) => selectedKeys.includes(o.key))
      .map((o) => `${o.key}. ${o.label}`)
    const extra = customInput.trim()
    const parts: string[] = []
    if (chosen.length > 0) parts.push(chosen.join('；'))
    if (extra) parts.push(extra)
    if (parts.length === 0) return
    onSubmit(parts.join('\n'))
  }

  const canSubmit = !disabled && (selectedKeys.length > 0 || customInput.trim().length > 0)

  return (
    <div className="chat-composer pb-0 pt-2">
      <div className="chat-column">
        <div
          className="lg-popover-enter rounded-2xl border bg-white p-3.5 space-y-2.5"
          style={{
            borderColor: 'var(--lg-border-blue)',
            boxShadow: 'var(--lg-shadow-sm)'
          }}
          role="dialog"
          aria-label="助手引导选择"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-5 h-5 rounded-md flex items-center justify-center shrink-0"
                style={{ background: 'var(--lg-blue-soft)', color: 'var(--lg-blue)' }}
              >
                <Sparkle size={12} weight="fill" aria-hidden="true" />
              </span>
              <div className="text-xs font-semibold leading-snug" style={{ color: 'var(--lg-text-primary)' }}>
                {guide.question}
                {guide.multiSelect && (
                  <span className="ml-1.5 font-normal text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
                    （可多选）
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              className="ea-focus p-1 rounded-full hover:bg-slate-100 cursor-pointer shrink-0"
              style={{ color: 'var(--lg-text-muted)' }}
              title="收起引导选择"
              aria-label="收起引导选择"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {guide.options.map((opt) => {
              const selected = selectedKeys.includes(opt.key)
              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleOption(opt.key)}
                  className="ea-focus lg-interactive text-left px-3 py-2 rounded-xl border text-xs flex items-start gap-2 cursor-pointer disabled:opacity-50"
                  style={{
                    background: selected ? 'var(--lg-blue-soft)' : '#F8FAFD',
                    borderColor: selected ? 'var(--lg-blue)' : 'var(--lg-border-hairline)',
                    color: 'var(--lg-text-primary)'
                  }}
                >
                  <span
                    className="w-4 h-4 mt-0.5 rounded-full border flex items-center justify-center shrink-0 text-[10px] font-semibold"
                    style={{
                      background: selected ? 'var(--lg-blue)' : '#FFFFFF',
                      borderColor: selected ? 'var(--lg-blue)' : 'var(--lg-border-strong)',
                      color: selected ? '#FFFFFF' : 'var(--lg-text-muted)'
                    }}
                  >
                    {selected ? <Check size={10} weight="bold" /> : opt.key}
                  </span>
                  <span className="flex-1 leading-relaxed">
                    {opt.label}
                    {opt.recommended && (
                      <span
                        className="ml-1.5 inline-block px-1.5 py-0.2 rounded-full text-[10px] font-medium"
                        style={{ background: 'var(--lg-blue-soft)', color: 'var(--lg-blue)' }}
                      >
                        推荐
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-2 pt-0.5">
            <input
              type="text"
              value={customInput}
              disabled={disabled}
              onChange={(e) => setCustomInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && canSubmit) {
                  e.preventDefault()
                  handleConfirm()
                }
              }}
              placeholder="或输入补充说明 / 其他想法…"
              className="ea-focus flex-1 h-8 px-3 rounded-xl border text-xs bg-slate-50/70"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
            />
            <button
              type="button"
              disabled={!canSubmit}
              onClick={handleConfirm}
              className="ea-focus lg-blue-btn h-8 px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0"
            >
              <PaperPlaneTilt size={12} weight="fill" aria-hidden="true" />
              <span>发送选择</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
