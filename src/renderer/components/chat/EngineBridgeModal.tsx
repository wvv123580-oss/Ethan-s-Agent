import React, { useMemo, useState } from 'react'
import { ArrowsLeftRight, Check, Columns, PaperPlaneRight, Sparkle, X } from '@phosphor-icons/react'
import { useShallow } from 'zustand/react/shallow'
import type { SessionEngineType } from '../../../shared/types/acp'
import { useAppStore } from '../../stores/appStore'
import { buildEngineHandoffPrompt } from '../../utils/engine-handoff'
import { ENGINE_LABELS } from '../workbench/engine-labels'

const ALL_ENGINES: Array<{ id: SessionEngineType; label: string; desc: string }> = [
  { id: 'antigravity-acp', label: 'Google 反重力', desc: 'Gemini / Claude 原生 ACP 深度协作' },
  { id: 'codex-acp', label: 'Codex ACP', desc: 'OpenAI Codex 本地代码工程引擎' },
  { id: 'third-party-api', label: '自定义模型 API', desc: 'OpenAI / Claude / Gemini 及中转接口' }
]

interface EngineBridgeModalProps {
  open: boolean
  initialTab?: 'handoff' | 'arena'
  onClose: () => void
}

export const EngineBridgeModal: React.FC<EngineBridgeModalProps> = ({
  open,
  initialTab = 'handoff',
  onClose
}) => {
  const {
    activeSession,
    activeWorkspaceId,
    createNewSession,
    selectSession,
    liveStreamsBySession,
    showToast
  } = useAppStore(
    useShallow((s) => ({
      activeSession: s.activeSession,
      activeWorkspaceId: s.activeWorkspaceId,
      createNewSession: s.createNewSession,
      selectSession: s.selectSession,
      liveStreamsBySession: s.liveStreamsBySession,
      showToast: s.showToast
    }))
  )

  const [tab, setTab] = useState<'handoff' | 'arena'>(initialTab)
  const [handoffTarget, setHandoffTarget] = useState<SessionEngineType>(() =>
    activeSession?.engineType === 'antigravity-acp' ? 'codex-acp' : 'antigravity-acp'
  )
  const [handoffPrompt, setHandoffPrompt] = useState('')
  const [busy, setBusy] = useState(false)

  // Arena state
  const [leftEngine, setLeftEngine] = useState<SessionEngineType>('antigravity-acp')
  const [rightEngine, setRightEngine] = useState<SessionEngineType>('codex-acp')
  const [arenaPrompt, setArenaPrompt] = useState('')
  const [arenaPair, setArenaPair] = useState<{
    leftId: string
    rightId: string
    leftEngine: SessionEngineType
    rightEngine: SessionEngineType
  } | null>(null)
  const [arenaDoneText, setArenaDoneText] = useState<{ left?: string; right?: string }>({})

  const autoBrief = useMemo(
    () => (activeSession ? buildEngineHandoffPrompt(activeSession, handoffTarget) : ''),
    [activeSession, handoffTarget]
  )

  if (!open) return null

  const handleHandoff = async (): Promise<void> => {
    if (!activeSession || busy) return
    const brief = (handoffPrompt.trim() || autoBrief).trim()
    if (!brief) return
    setBusy(true)
    try {
      await createNewSession(handoffTarget, activeWorkspaceId)
      const nextSession = useAppStore.getState().activeSession
      if (nextSession) {
        onClose()
        showToast(`已交棒给 ${ENGINE_LABELS[handoffTarget]}`, 2400)
        void useAppStore.getState().sendMessage(brief)
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 3000)
    } finally {
      setBusy(false)
    }
  }

  const handleRunArena = async (): Promise<void> => {
    const q = arenaPrompt.trim()
    if (!q || busy) return
    setBusy(true)
    setArenaDoneText({})
    try {
      const [sLeft, sRight] = await Promise.all([
        window.api.session.create({
          workspaceId: activeWorkspaceId,
          title: `[对比] ${q.slice(0, 18)}`,
          engineType: leftEngine
        }),
        window.api.session.create({
          workspaceId: activeWorkspaceId,
          title: `[对比] ${q.slice(0, 18)}`,
          engineType: rightEngine
        })
      ])
      setArenaPair({
        leftId: sLeft.id,
        rightId: sRight.id,
        leftEngine,
        rightEngine
      })
      // Refresh session list so both sessions exist in sidebar
      const list = await window.api.session.list()
      useAppStore.setState({ sessions: list })

      // Fire both engines concurrently!
      void Promise.allSettled([
        window.api.chat.send({ sessionId: sLeft.id, text: q }).then(async () => {
          const detail = await window.api.session.get(sLeft.id)
          const lastAssistant = [...(detail?.messages ?? [])].reverse().find((m) => m.role === 'assistant')
          const text = lastAssistant?.blocks.filter((b) => b.type === 'text').map((b) => (b.type === 'text' ? b.text : '')).join('\n')
          if (text) setArenaDoneText((prev) => ({ ...prev, left: text }))
        }),
        window.api.chat.send({ sessionId: sRight.id, text: q }).then(async () => {
          const detail = await window.api.session.get(sRight.id)
          const lastAssistant = [...(detail?.messages ?? [])].reverse().find((m) => m.role === 'assistant')
          const text = lastAssistant?.blocks.filter((b) => b.type === 'text').map((b) => (b.type === 'text' ? b.text : '')).join('\n')
          if (text) setArenaDoneText((prev) => ({ ...prev, right: text }))
        })
      ])
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 3000)
    } finally {
      setBusy(false)
    }
  }

  const leftLiveText = arenaPair
    ? liveStreamsBySession[arenaPair.leftId]?.text || arenaDoneText.left || ''
    : ''
  const rightLiveText = arenaPair
    ? liveStreamsBySession[arenaPair.rightId]?.text || arenaDoneText.right || ''
    : ''

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6 lg-scrim-enter"
      style={{ background: 'var(--lg-scrim)' }}
      onClick={onClose}
    >
      <div
        className="lg-popover lg-modal-enter w-full max-w-4xl max-h-[84vh] flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--lg-border-hairline)' }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('handoff')}
              className={`h-8 px-3 rounded-lg font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'handoff' ? 'surface-primary' : 'surface-button'
              }`}
            >
              <ArrowsLeftRight size={14} />
              <span>跨引擎接力</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('arena')}
              className={`h-8 px-3 rounded-lg font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'arena' ? 'surface-primary' : 'surface-button'
              }`}
            >
              <Columns size={14} />
              <span>双引擎同台对比</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="surface-icon"
            aria-label="关闭窗口"
          >
            <X size={15} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto ea-scroll p-5 space-y-4">
          {tab === 'handoff' ? (
            <>
              <div>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                  把当前工作区与任务脉络，一键交棒给另一个引擎
                </h3>
                <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
                  例如：用 Google 反重力做架构规划，再一键交棒给 Codex ACP 改代码，或交棒给自定义 API 润色评审。
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {ALL_ENGINES.map((eng) => {
                  const selected = handoffTarget === eng.id
                  const isCurrent = activeSession?.engineType === eng.id
                  return (
                    <button
                      key={eng.id}
                      type="button"
                      onClick={() => setHandoffTarget(eng.id)}
                      className="p-3 rounded-xl border text-left cursor-pointer transition-colors"
                      style={{
                        background: selected ? 'var(--lg-blue-soft)' : 'var(--lg-content-subtle)',
                        borderColor: selected ? 'var(--lg-blue)' : 'var(--lg-border-hairline)'
                      }}
                    >
                      <div className="flex items-center justify-between font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                        <span>{eng.label}</span>
                        {isCurrent && (
                          <span className="text-[10px]" style={{ color: 'var(--lg-text-muted)' }}>
                            当前
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
                        {eng.desc}
                      </p>
                    </button>
                  )
                })}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-medium block" style={{ color: 'var(--lg-text-secondary)' }}>
                    自动生成的交接简报（可按需微调）
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const modified = Array.from(
                        new Set(
                          (activeSession?.changes ?? [])
                            .filter((c) => !c.undone)
                            .map((c) => c.relativePath)
                        )
                      )
                      const fileList = modified.length > 0 ? modified.map((f) => `- \`${f}\``).join('\n') : '- （请结合工作区近期 git diff 审阅）'
                      setHandoffPrompt(
                        `请以独立 Code Reviewer 视角，严格按“高危 Bug / 边界缺陷 / 性能隐患 / 改进建议”逐条审阅以下本次改动的文件，先给结论和具体行号，不要泛泛夸奖：\n\n### 待审阅文件\n${fileList}\n\n### 上下文摘要\n${autoBrief}`
                      )
                    }}
                    className="ea-focus h-6 px-2 rounded-md border text-[11px] font-medium cursor-pointer"
                    style={{
                      background: 'var(--lg-blue-soft)',
                      borderColor: 'var(--lg-border-blue)',
                      color: 'var(--lg-blue)'
                    }}
                  >
                    一键生成独立 Code Review 简报
                  </button>
                </div>
                <textarea
                  rows={8}
                  value={handoffPrompt || autoBrief}
                  onChange={(e) => setHandoffPrompt(e.target.value)}
                  className="w-full p-3 rounded-xl border text-xs leading-relaxed ea-scroll"
                  style={{
                    background: 'var(--lg-content-subtle)',
                    borderColor: 'var(--lg-border-hairline)',
                    color: 'var(--lg-text-primary)'
                  }}
                />
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={onClose} className="surface-button h-8 px-3.5">
                  取消
                </button>
                <button
                  type="button"
                  disabled={busy || !activeSession}
                  onClick={() => void handleHandoff()}
                  className="surface-button surface-primary h-8 px-4 inline-flex items-center gap-1.5"
                >
                  <PaperPlaneRight size={13} weight="fill" />
                  <span>交棒给 {ENGINE_LABELS[handoffTarget]}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                  同一道题，双引擎左右分屏实时 PK
                </h3>
                <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
                  同时发给两个引擎对比思路与代码质量，满意哪一边就一键「采纳继续」。
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>左侧引擎</span>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_ENGINES.map((eng) => (
                      <button
                        key={eng.id}
                        type="button"
                        onClick={() => setLeftEngine(eng.id)}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-medium cursor-pointer border ${
                          leftEngine === eng.id ? 'surface-primary' : 'surface-button'
                        }`}
                      >
                        {eng.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>右侧引擎</span>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_ENGINES.map((eng) => (
                      <button
                        key={eng.id}
                        type="button"
                        onClick={() => setRightEngine(eng.id)}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-medium cursor-pointer border ${
                          rightEngine === eng.id ? 'surface-primary' : 'surface-button'
                        }`}
                      >
                        {eng.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={arenaPrompt}
                  onChange={(e) => setArenaPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void handleRunArena()
                    }
                  }}
                  placeholder="输入要让两个引擎同台作答的问题或需求…"
                  className="flex-1 h-9 px-3 rounded-xl border text-xs"
                  style={{
                    background: 'var(--lg-content-subtle)',
                    borderColor: 'var(--lg-border-hairline)',
                    color: 'var(--lg-text-primary)'
                  }}
                />
                <button
                  type="button"
                  disabled={busy || !arenaPrompt.trim()}
                  onClick={() => void handleRunArena()}
                  className="surface-button surface-primary h-9 px-4 inline-flex items-center gap-1.5 shrink-0"
                >
                  <Sparkle size={13} weight="fill" />
                  <span>同台开跑</span>
                </button>
              </div>

              {arenaPair && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {[
                    { side: 'left', id: arenaPair.leftId, engine: arenaPair.leftEngine, text: leftLiveText },
                    { side: 'right', id: arenaPair.rightId, engine: arenaPair.rightEngine, text: rightLiveText }
                  ].map((pane) => (
                    <div
                      key={pane.side}
                      className="rounded-xl border flex flex-col overflow-hidden"
                      style={{
                        background: 'var(--lg-content-subtle)',
                        borderColor: 'var(--lg-border-hairline)'
                      }}
                    >
                      <div
                        className="px-3 py-2 border-b flex items-center justify-between"
                        style={{ borderColor: 'var(--lg-border-hairline)' }}
                      >
                        <span className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                          {ENGINE_LABELS[pane.engine]}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void selectSession(pane.id)
                            onClose()
                          }}
                          className="surface-button surface-primary h-6 px-2.5 text-[11px] inline-flex items-center gap-1"
                        >
                          <Check size={11} weight="bold" />
                          <span>采纳此方案继续</span>
                        </button>
                      </div>
                      <div
                        className="p-3 h-64 overflow-y-auto ea-scroll whitespace-pre-wrap leading-relaxed"
                        style={{ color: 'var(--lg-text-primary)' }}
                      >
                        {pane.text || '正在思考与生成中…'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
