import React, { useState } from 'react'
import { ArrowUUpLeft, CaretRight, FileText } from '@phosphor-icons/react'
import type { FileChangeRecord } from '../../../shared/types/agent'
import { useAppStore } from '../../stores/appStore'

interface TurnRollbackBarProps {
  turnId: string
  changes: FileChangeRecord[]
}

export const TurnRollbackBar: React.FC<TurnRollbackBarProps> = ({ turnId, changes }) => {
  const openFilePreview = useAppStore((state) => state.openFilePreview)
  const undoTurnChanges = useAppStore((state) => state.undoTurnChanges)
  const [rollingBack, setRollingBack] = useState(false)

  if (changes.length === 0) return null

  const firstPath = changes[0]?.relativePath ?? null

  const activeChanges = changes.filter((c) => !c.undone)
  const totalAdd = changes.reduce((sum, c) => sum + c.additions, 0)
  const totalDel = changes.reduce((sum, c) => sum + c.deletions, 0)
  const allUndone = activeChanges.length === 0

  const handleRollback = async (): Promise<void> => {
    if (allUndone || rollingBack) return
    setRollingBack(true)
    try {
      await undoTurnChanges(turnId)
    } finally {
      setRollingBack(false)
    }
  }

  return (
    <div
      className="lg-surface-card rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs lg-msg-enter"
      style={{ background: '#FAFAFB' }}
    >
      <button
        type="button"
        onClick={() => openFilePreview(firstPath)}
        className="ea-focus flex items-center gap-2 cursor-pointer hover:opacity-80 transition-opacity"
      >
        <FileText size={13} style={{ color: 'var(--lg-text-muted)' }} aria-hidden="true" />
        <span className="font-medium" style={{ color: 'var(--lg-text-primary)' }}>
          {changes.length} 个文件已更改
        </span>
        <span className="ea-mono ea-tabular font-medium inline-flex items-center gap-1.5">
          <span style={{ color: 'var(--lg-success)' }}>+{totalAdd}</span>
          <span style={{ color: 'var(--lg-danger)' }}>-{totalDel}</span>
        </span>
      </button>

      <div className="flex items-center gap-1.5">
        {allUndone ? (
          <span className="px-2 py-0.5 rounded-md" style={{ color: 'var(--lg-text-muted)' }}>
            本轮改动已回滚
          </span>
        ) : (
          <button
            type="button"
            disabled={rollingBack}
            onClick={() => void handleRollback()}
            className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border flex items-center gap-1.5 font-medium cursor-pointer bg-white hover:bg-zinc-50 disabled:opacity-40"
            style={{
              borderColor: 'var(--lg-border-hairline)',
              color: 'var(--lg-text-secondary)'
            }}
          >
            <ArrowUUpLeft size={12} aria-hidden="true" />
            <span>{rollingBack ? '回滚中...' : '回滚到这一轮之前'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => openFilePreview(firstPath)}
          className="ea-focus p-1 rounded hover:bg-zinc-100 cursor-pointer"
          style={{ color: 'var(--lg-text-muted)' }}
          title="在预览器中查看修改的文件"
          aria-label="在预览器中查看修改的文件"
        >
          <CaretRight size={12} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
