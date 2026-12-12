import React, { useEffect, useState } from 'react'
import { ArrowClockwise, CheckCircle, GitDiff, Warning, X } from '@phosphor-icons/react'
import { useShallow } from 'zustand/react/shallow'
import type { DevelopmentJob } from '../../../shared/types/execution'
import type { SubmissionRecord, WorkflowInspection } from '../../../shared/types/workflow'
import { useAppStore } from '../../stores/appStore'
import { clearDraftStorageWarning, useDrafts } from '../../stores/drafts'
import { CustomCheckbox } from '../ui/CustomCheckbox'

type ExtendedWorkflowInspection = WorkflowInspection & { quarantinedNotice?: string }

/**
 * Claude-style inline contextual action strip rendered cleanly above the composer.
 * Occupies 0px height when idle; surfaces interrupted submissions, exhausted repair budgets,
 * quarantined checkpoints, ready candidate patches, and draft storage warnings with 1-click actions.
 */
export const InlineActionStrip: React.FC = () => {
  const { id, status, refreshWorkspaceFiles, sendMessage, showToast } = useAppStore(
    useShallow((s) => ({
      id: s.activeSession?.id,
      status: s.agentStatus,
      refreshWorkspaceFiles: s.refreshWorkspaceFiles,
      sendMessage: s.sendMessage,
      showToast: s.showToast
    }))
  )
  const storageWarning = useDrafts((s) => s.lastStorageWarning)

  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([])
  const [workflow, setWorkflow] = useState<ExtendedWorkflowInspection | null>(null)
  const [jobs, setJobs] = useState<DevelopmentJob[]>([])
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({})
  const [expandedDiffId, setExpandedDiffId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const isActivelyStreaming = status === 'streaming' || status === 'executing_tools'

  useEffect(() => {
    if (!id) {
      setSubmissions([])
      setWorkflow(null)
      setJobs([])
      return
    }
    // Avoid firing 3 IPC + disk reads on every thinking/streaming/tool status transition.
    if (isActivelyStreaming) return
    let cancelled = false
    const load = async (): Promise<void> => {
      try {
        const [batches, flow, devJobs] = await Promise.all([
          window.api.chat.submissions(id).catch(() => []),
          window.api.workflow.inspect(id).catch(() => null),
          window.api.development.list(id).catch(() => [])
        ])
        if (cancelled) return
        setSubmissions(batches.filter((b) => b.stage !== 'completed' && b.stage !== 'dismissed'))
        setWorkflow(flow as ExtendedWorkflowInspection | null)
        setJobs(devJobs.filter((j) => j.status === 'ready' || j.status === 'applied'))
      } catch {
        // non-fatal
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [id, status, isActivelyStreaming])

  const act = async (fn: () => Promise<unknown>, successMsg?: string): Promise<void> => {
    if (!id || busy) return
    setBusy(true)
    try {
      await fn()
      if (successMsg) showToast(successMsg, 2200)
      const [batches, flow, devJobs] = await Promise.all([
        window.api.chat.submissions(id).catch(() => []),
        window.api.workflow.inspect(id).catch(() => null),
        window.api.development.list(id).catch(() => [])
      ])
      setSubmissions(batches.filter((b) => b.stage !== 'completed' && b.stage !== 'dismissed'))
      setWorkflow(flow as ExtendedWorkflowInspection | null)
      setJobs(devJobs.filter((j) => j.status === 'ready' || j.status === 'applied'))
      await refreshWorkspaceFiles()
      useAppStore.setState((s) => ({ workspaceChangeRevision: s.workspaceChangeRevision + 1 }))
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 3200)
    } finally {
      setBusy(false)
    }
  }

  const budgetExhausted = Boolean(workflow?.task && workflow.task.repairs > 2)
  const quarantinedNotice = workflow?.quarantinedNotice
  const readyJobs = jobs.filter((j) => j.status === 'ready' && j.patches.length > 0)
  const appliedJobs = jobs.filter((j) => j.status === 'applied' && j.patches.length > 0)

  const hasAny =
    Boolean(storageWarning) ||
    submissions.length > 0 ||
    budgetExhausted ||
    Boolean(quarantinedNotice) ||
    readyJobs.length > 0 ||
    appliedJobs.length > 0

  if (!id || !hasAny) return null

  const isStreaming = ['streaming', 'executing_tools', 'awaiting_approval'].includes(status)

  return (
    <div className="chat-column pb-2 space-y-2 text-xs">
      {/* 1. Draft Image Storage Warning */}
      {storageWarning && (
        <div
          className="rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3"
          style={{
            background: 'var(--lg-warning-soft)',
            borderColor: 'var(--lg-border-hairline)',
            color: 'var(--lg-text-primary)'
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Warning size={15} style={{ color: 'var(--lg-warning)' }} className="shrink-0" />
            <span className="truncate">{storageWarning}</span>
          </div>
          <button
            type="button"
            onClick={clearDraftStorageWarning}
            className="p-1 rounded-md hover:opacity-75 cursor-pointer shrink-0"
            aria-label="关闭提示"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* 2. Quarantined Checkpoint Notice */}
      {quarantinedNotice && (
        <div
          className="rounded-xl border px-3.5 py-2.5 flex items-center gap-2"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)',
            color: 'var(--lg-text-secondary)'
          }}
        >
          <Warning size={15} style={{ color: 'var(--lg-warning)' }} className="shrink-0" />
          <span>{quarantinedNotice}</span>
        </div>
      )}

      {/* 3. Interrupted Submissions Recovery */}
      {submissions.map((batch) => (
        <div
          key={batch.id}
          className="rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
          style={{
            background: 'var(--lg-content-surface)',
            borderColor: 'var(--lg-border-strong)'
          }}
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--lg-text-primary)' }}>
              <Warning size={14} style={{ color: 'var(--lg-warning)' }} />
              <span>
                {batch.stage === 'command_done'
                  ? '指令已执行，正文尚未发送'
                  : '上次发送结果待核对（已禁止自动重放）'}
              </span>
            </div>
            {batch.payload.text && (
              <p className="truncate text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
                {batch.payload.text}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {batch.stage === 'command_done' && (
              <button
                type="button"
                disabled={busy || isStreaming}
                onClick={() =>
                  void act(async () => {
                    const p = await window.api.chat.recoverSubmission(id, batch.id)
                    if (useAppStore.getState().activeSession?.id === id) {
                      await sendMessage(p.text, p.attachments, p.command)
                    }
                  }, '已恢复发送正文')
                }
                className="surface-button surface-primary h-7 px-3 text-xs"
              >
                继续发送正文
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(() => window.api.chat.dismissSubmission(id, batch.id), '已归档中断批次')
              }
              className="surface-button h-7 px-2.5 text-xs"
            >
              已核对归档
            </button>
          </div>
        </div>
      ))}

      {/* 4. Exhausted Repair Budget Recovery */}
      {budgetExhausted && workflow?.task && (
        <div
          className="rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
          style={{
            background: 'var(--lg-content-surface)',
            borderColor: 'var(--lg-border-blue)'
          }}
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--lg-text-primary)' }}>
              <ArrowClockwise size={14} style={{ color: 'var(--lg-blue)' }} />
              <span>当前任务验证修复已达上限（{workflow.task.repairs} 次）</span>
            </div>
            <p className="truncate text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
              目标：{workflow.task.goal}
            </p>
          </div>
          <button
            type="button"
            disabled={busy || isStreaming}
            onClick={() =>
              void act(async () => {
                const prompt = await window.api.workflow.recovery(id, true)
                if (useAppStore.getState().activeSession?.id === id) {
                  await sendMessage(prompt)
                }
              }, '已重置修复预算并继续任务')
            }
            className="surface-button surface-primary h-7 px-3 text-xs shrink-0"
          >
            核对文件并重置预算继续
          </button>
        </div>
      )}

      {/* 5. Ready / Applied Candidate Patches */}
      {[...readyJobs, ...appliedJobs].map((job) => {
        const isReady = job.status === 'ready'
        const isDiffOpen = expandedDiffId === job.id
        return (
          <div
            key={job.id}
            className="rounded-xl border px-3.5 py-2.5 space-y-2"
            style={{
              background: 'var(--lg-content-surface)',
              borderColor: 'var(--lg-border-strong)'
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                {isReady ? (
                  <GitDiff size={14} style={{ color: 'var(--lg-blue)' }} />
                ) : (
                  <CheckCircle size={14} style={{ color: 'var(--lg-success)' }} />
                )}
                <span>
                  {isReady
                    ? `候选补丁待审阅（${job.patches.length} 个文件）`
                    : `已应用补丁（${job.patches.length} 个文件）`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExpandedDiffId(isDiffOpen ? null : job.id)}
                  className="surface-text h-7 px-2 text-xs"
                >
                  {isDiffOpen ? '收起 Diff' : '查看 Diff'}
                </button>
                {isReady && (
                  <button
                    type="button"
                    disabled={busy || !reviewed[job.id] || job.conflicts.length > 0 || isStreaming}
                    onClick={() => void act(() => window.api.development.apply(id, job.id), '补丁已应用')}
                    className="surface-button surface-primary h-7 px-3 text-xs"
                  >
                    确认应用
                  </button>
                )}
                {!isReady && (
                  <button
                    type="button"
                    disabled={busy || isStreaming}
                    onClick={() => void act(() => window.api.development.rollback(id, job.id), '补丁已回滚')}
                    className="surface-button h-7 px-3 text-xs"
                  >
                    回滚变更
                  </button>
                )}
              </div>
            </div>

            {isReady && (
              <CustomCheckbox
                checked={reviewed[job.id] ?? false}
                onChange={(next) => setReviewed((prev) => ({ ...prev, [job.id]: next }))}
                label="我已审阅候选 Diff，确认应用到当前工作区"
              />
            )}

            {isDiffOpen && (
              <div className="space-y-1.5 max-h-48 overflow-y-auto ea-scroll">
                {job.patches.map((patch, idx) => (
                  <pre
                    key={idx}
                    className="ea-mono text-[11px] p-2.5 rounded-lg overflow-x-auto whitespace-pre-wrap"
                    style={{
                      background: 'var(--lg-content-subtle)',
                      color: 'var(--lg-text-secondary)'
                    }}
                  >
                    {patch.path}
                    {'\n'}
                    {patch.diff}
                  </pre>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
