import { useShallow } from 'zustand/react/shallow'
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowClockwise, Gauge, TerminalWindow } from '@phosphor-icons/react'
import { useAppStore } from '../../stores/appStore'

function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(n)
}

function formatIsoResetTime(iso?: string): string {
  if (!iso) return '满额待用'
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return ''
  const remainMs = ts - Date.now()
  if (remainMs <= 0) return '即将刷新'
  const totalMin = Math.ceil(remainMs / 60000)
  const d = new Date(ts)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  if (totalMin < 60) return `${totalMin}分后重置 (${hh}:${mi})`
  const hrs = Math.floor(totalMin / 60)
  if (hrs < 24) return `${hrs}小时后重置 (${hh}:${mi})`
  return `${mm}/${dd} ${hh}:${mi} 重置`
}

function formatResetCountdown(oldestTs: number | undefined, windowHours: number): string {
  if (!oldestTs) return '当前窗口未消耗'
  const resetAt = oldestTs + windowHours * 60 * 60 * 1000
  const remainMs = Math.max(0, resetAt - Date.now())
  if (remainMs === 0) return '即将滚动释放'
  const totalMin = Math.ceil(remainMs / 60000)
  if (totalMin < 60) return `约 ${totalMin} 分钟后滚动释放`
  const hrs = Math.floor(totalMin / 60)
  const mins = totalMin % 60
  if (hrs < 24) return `约 ${hrs} 小时${mins > 0 ? ` ${mins} 分` : ''}后释放`
  const days = Math.floor(hrs / 24)
  const remHrs = hrs % 24
  return `约 ${days} 天${remHrs > 0 ? ` ${remHrs} 小时` : ''}后释放`
}

interface PopoverPosition {
  left: number
  bottom: number
  maxHeight: number
}

const POPOVER_WIDTH = 288

interface QuotaPopoverButtonProps {
  mode?: 'auto' | 'antigravity' | 'codex' | 'api'
  tabIndex?: number
}

export const QuotaPopoverButton: React.FC<QuotaPopoverButtonProps> = ({
  mode = 'auto',
  tabIndex = 0
}) => {
  const {
    activeSession,
    acpState,
    codexAcpState,
    sidebarOpen,
    quotaSnapshot,
    quotaLoading,
    refreshQuota,
    openAcpUsageTerminal,
    setSettingsOpen
  } = useAppStore(useShallow((state) => ({
    activeSession: state.activeSession,
    acpState: state.acpState,
    codexAcpState: state.codexAcpState,
    sidebarOpen: state.sidebarOpen,
    quotaSnapshot: state.quotaSnapshot,
    quotaLoading: state.quotaLoading,
    refreshQuota: state.refreshQuota,
    openAcpUsageTerminal: state.openAcpUsageTerminal,
    setSettingsOpen: state.setSettingsOpen
  })))

  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<PopoverPosition | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const resolvedMode: 'antigravity' | 'codex' | 'api' =
    mode !== 'auto'
      ? mode
      : activeSession?.engineType === 'codex-acp'
        ? 'codex'
        : (activeSession?.engineType ?? 'antigravity-acp') === 'antigravity-acp'
          ? 'antigravity'
          : 'api'
  const isCodexAcp = resolvedMode === 'codex'
  const isAcp = resolvedMode === 'antigravity'

  const updatePosition = useCallback((): void => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - POPOVER_WIDTH - 8))
    const bottom = Math.max(8, window.innerHeight - rect.top + 8)
    const maxHeight = Math.max(220, rect.top - 24)
    setPos({ left, bottom, maxHeight })
  }, [])

  useEffect(() => {
    if (!sidebarOpen && open) {
      setOpen(false)
    }
  }, [sidebarOpen, open])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return
    void refreshQuota(false)
    const onMouseDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onScrollOrResize = (): void => {
      updatePosition()
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [open, refreshQuota, updatePosition])

  const ag = quotaSnapshot?.antigravity
  const currentProviderQuota = quotaSnapshot?.providers.find(
    (p) => p.providerId === activeSession?.providerId
  )
  const anyOkProviderQuota =
    currentProviderQuota ?? quotaSnapshot?.providers.find((p) => p.status === 'ok') ?? quotaSnapshot?.providers[0]

  // Build concise inline label for the sidebar trigger row
  const cliQ = ag?.cliQuota
  const codexQ = quotaSnapshot?.codex
  const codexCliQ = codexQ?.cliQuota
  const triggerLabel = isCodexAcp
    ? (() => {
        if (codexCliQ?.status === 'ok') {
          const h5 = codexCliQ.fiveHour?.remainingPercent
          const wk = codexCliQ.weekly?.remainingPercent
          if (typeof h5 === 'number' && typeof wk === 'number') {
            return `5h ${h5}% · 周 ${wk}%`
          }
          if (typeof h5 === 'number') return `5h ${h5}%`
          if (typeof wk === 'number') return `周 ${wk}%`
        }
        const turns = codexQ?.fiveHour.turns ?? 0
        return turns > 0 ? `5h · ${turns} 轮` : '额度监控'
      })()
    : isAcp
      ? (() => {
          if (cliQ?.status === 'ok') {
            const gPct = cliQ.gemini?.fiveHour?.remainingPercent ?? cliQ.gemini?.weekly?.remainingPercent
            const cPct = cliQ.claude?.fiveHour?.remainingPercent ?? cliQ.claude?.weekly?.remainingPercent
            if (typeof gPct === 'number' && typeof cPct === 'number') {
              return `G ${gPct}% · C ${cPct}%`
            }
            if (typeof gPct === 'number') return `G ${gPct}%`
            if (typeof cPct === 'number') return `C ${cPct}%`
          }
          const g5 = ag?.gemini.fiveHour.turns ?? 0
          const c5 = ag?.claude.fiveHour.turns ?? 0
          if (g5 + c5 > 0) return `5h · G${g5} / C${c5}`
          return '额度监控'
        })()
      : anyOkProviderQuota?.status === 'ok' && typeof anyOkProviderQuota.availableBalance === 'number'
        ? `余额 ${anyOkProviderQuota.currency === 'CNY' ? '¥' : '$'}${anyOkProviderQuota.availableBalance.toFixed(2)}`
        : '额度监控'

  const ctxUsage = isCodexAcp
    ? (codexQ?.contextUsage ?? codexAcpState?.contextUsage)
    : (ag?.contextUsage ?? acpState?.contextUsage)
  const ctxPct =
    ctxUsage && ctxUsage.size > 0
      ? Math.min(100, Math.round((ctxUsage.used / ctxUsage.size) * 100))
      : 0

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        tabIndex={tabIndex}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className="ea-focus lg-interactive w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-zinc-200/50"
        style={{ color: 'var(--lg-text-secondary)' }}
        title="查看当前引擎可用与已用额度"
      >
        <span className="flex items-center gap-2 min-w-0">
          <Gauge size={14} style={{ color: 'var(--lg-blue)' }} aria-hidden="true" />
          <span className="truncate font-medium">
            {isCodexAcp ? 'Codex 额度' : isAcp ? '反重力额度' : 'API 额度'}
          </span>
        </span>
        <span className="ea-tabular text-[11px] shrink-0" style={{ color: 'var(--lg-text-muted)' }}>
          {triggerLabel}
        </span>
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={isCodexAcp ? 'Codex ACP 额度' : isAcp ? 'Google 反重力额度' : '第三方 API 额度'}
            className="lg-popover lg-popover-enter fixed rounded-xl p-3 z-[100] space-y-3 text-xs overflow-y-auto ea-scroll"
            style={{
              left: pos.left,
              bottom: pos.bottom,
              width: POPOVER_WIDTH,
              maxHeight: pos.maxHeight,
              color: 'var(--lg-text-primary)'
            }}
          >
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold flex items-center gap-1.5">
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ background: isAcp || isCodexAcp ? 'var(--lg-blue)' : 'var(--lg-ink)' }}
              />
              <span>{isCodexAcp ? 'Codex ACP 额度' : isAcp ? 'Google 反重力额度' : '第三方 API 额度'}</span>
            </div>
            <button
              type="button"
              disabled={quotaLoading}
              onClick={() => void refreshQuota(true)}
              className="ea-focus lg-interactive p-1 rounded-md hover:bg-zinc-100 cursor-pointer disabled:opacity-40"
              style={{ color: 'var(--lg-text-muted)' }}
              title="刷新额度数据"
              aria-label="刷新额度数据"
            >
              <ArrowClockwise size={13} className={quotaLoading ? 'animate-spin' : ''} />
            </button>
          </div>

          {isCodexAcp ? (
            <div className="space-y-2.5">
              {ctxUsage && ctxUsage.size > 0 && (
                <div
                  className="rounded-lg px-2.5 py-2 space-y-1"
                  style={{ background: 'var(--lg-content-subtle)' }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span style={{ color: 'var(--lg-text-secondary)' }}>当前会话上下文</span>
                    <span className="ea-tabular font-medium">
                      {formatCompactTokens(ctxUsage.used)} / {formatCompactTokens(ctxUsage.size)} ({ctxPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--lg-content-pill)' }}>
                    <div
                      className="h-full rounded-full lg-progress-fill"
                      style={{
                        width: `${ctxPct}%`,
                        background: ctxPct >= 80 ? 'var(--lg-danger)' : 'var(--lg-blue)'
                      }}
                    />
                  </div>
                </div>
              )}

              <div
                className="rounded-lg border p-2.5 space-y-2"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <div className="font-semibold text-[11px] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span>Codex 额度池</span>
                    {codexCliQ?.planType && (
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded-md uppercase"
                        style={{
                          background: 'var(--lg-content-subtle)',
                          color: 'var(--lg-text-secondary)'
                        }}
                      >
                        {codexCliQ.planType}
                      </span>
                    )}
                  </span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded-md shrink-0"
                    style={{
                      background: codexCliQ?.status === 'ok' ? 'var(--lg-blue-soft)' : 'var(--lg-content-subtle)',
                      color: codexCliQ?.status === 'ok' ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                    }}
                  >
                    {codexCliQ?.status === 'ok' ? '官方实测' : '本机统计'}
                  </span>
                </div>
                {codexCliQ?.status === 'ok' && (codexCliQ.fiveHour || codexCliQ.weekly) ? (
                  <div className="space-y-1.5">
                    {codexCliQ.fiveHour && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span style={{ color: 'var(--lg-text-muted)' }}>5 小时剩余</span>
                          <span
                            className="ea-tabular font-semibold"
                            style={{
                              color:
                                codexCliQ.fiveHour.remainingPercent <= 20
                                  ? 'var(--lg-danger)'
                                  : 'var(--lg-text-primary)'
                            }}
                          >
                            {codexCliQ.fiveHour.remainingPercent}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--lg-content-pill)' }}>
                          <div
                            className="h-full rounded-full lg-progress-fill"
                            style={{
                              width: `${codexCliQ.fiveHour.remainingPercent}%`,
                              background:
                                codexCliQ.fiveHour.remainingPercent <= 20
                                  ? 'var(--lg-danger)'
                                  : 'var(--lg-blue)'
                            }}
                          />
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--lg-text-muted)' }}>
                          {formatIsoResetTime(codexCliQ.fiveHour.resetAt)}
                        </div>
                      </div>
                    )}
                    {codexCliQ.weekly && (
                      <div className="space-y-1 pt-0.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span style={{ color: 'var(--lg-text-muted)' }}>本周剩余</span>
                          <span
                            className="ea-tabular font-semibold"
                            style={{
                              color:
                                codexCliQ.weekly.remainingPercent <= 20
                                  ? 'var(--lg-danger)'
                                  : 'var(--lg-text-primary)'
                            }}
                          >
                            {codexCliQ.weekly.remainingPercent}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--lg-content-pill)' }}>
                          <div
                            className="h-full rounded-full lg-progress-fill"
                            style={{
                              width: `${codexCliQ.weekly.remainingPercent}%`,
                              background:
                                codexCliQ.weekly.remainingPercent <= 20
                                  ? 'var(--lg-danger)'
                                  : 'var(--lg-blue)'
                            }}
                          />
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--lg-text-muted)' }}>
                          {formatIsoResetTime(codexCliQ.weekly.resetAt)}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--lg-text-muted)' }}>5 小时已用</span>
                      <span className="ea-tabular font-medium">
                        {codexQ?.fiveHour.turns ?? 0} 轮 · ~{formatCompactTokens(codexQ?.fiveHour.tokens ?? 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--lg-text-muted)' }}>一周 (7天) 已用</span>
                      <span className="ea-tabular font-medium">
                        {codexQ?.weekly.turns ?? 0} 轮 · ~{formatCompactTokens(codexQ?.weekly.tokens ?? 0)}
                      </span>
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--lg-text-muted)' }}>
                      5h 窗口：{formatResetCountdown(codexQ?.fiveHour.oldestInWindowAt, 5)}
                    </div>
                  </>
                )}
              </div>

              {(codexCliQ?.limitReached || codexQ?.lastRateLimitedAt) && (
                <div
                  className="rounded-lg px-2.5 py-1.5 text-[11px]"
                  style={{ background: 'var(--lg-danger-soft)', color: 'var(--lg-danger)' }}
                >
                  当前已触发 Codex 限额，可点击右上角刷新最新剩余百分比。
                </div>
              )}

              <div className="text-[10px] leading-relaxed" style={{ color: 'var(--lg-text-muted)' }}>
                {codexCliQ?.status === 'ok'
                  ? `数据来源：Codex 官方额度接口（更新于 ${new Date(codexCliQ.fetchedAt).toLocaleTimeString()}），缓存 60 秒。`
                  : codexCliQ?.error
                    ? `抓取提示：${codexCliQ.error}`
                    : '点击右上角刷新可自动读取本机 Codex 登录态获取精确剩余额度。'}
              </div>

              <div className="flex items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    void openAcpUsageTerminal('codex-acp')
                    setOpen(false)
                  }}
                  className="ea-focus lg-blue-btn flex-1 h-7 px-2.5 rounded-lg font-medium flex items-center justify-center gap-1 cursor-pointer"
                >
                  <TerminalWindow size={12} />
                  <span>打开 Codex 终端</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    setSettingsOpen(true, 'usage')
                  }}
                  className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border font-medium cursor-pointer bg-white hover:bg-zinc-50"
                  style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
                >
                  详情
                </button>
              </div>
            </div>
          ) : isAcp ? (
            <div className="space-y-2.5">
              {ctxUsage && ctxUsage.size > 0 && (
                <div
                  className="rounded-lg px-2.5 py-2 space-y-1"
                  style={{ background: 'var(--lg-content-subtle)' }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span style={{ color: 'var(--lg-text-secondary)' }}>当前会话上下文</span>
                    <span className="ea-tabular font-medium">
                      {formatCompactTokens(ctxUsage.used)} / {formatCompactTokens(ctxUsage.size)} ({ctxPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-zinc-200 overflow-hidden">
                    <div
                      className="h-full rounded-full lg-progress-fill"
                      style={{
                        width: `${ctxPct}%`,
                        background: ctxPct >= 80 ? 'var(--lg-danger)' : 'var(--lg-blue)'
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Gemini Pool */}
              <div
                className="rounded-lg border p-2.5 space-y-2"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <div className="font-semibold text-[11px] flex items-center justify-between">
                  <span>Gemini 模型池</span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded-md"
                    style={{
                      background: cliQ?.status === 'ok' ? 'var(--lg-blue-soft)' : 'var(--lg-content-subtle)',
                      color: cliQ?.status === 'ok' ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                    }}
                  >
                    {cliQ?.status === 'ok' ? 'CLI 实测' : '本机统计'}
                  </span>
                </div>
                {cliQ?.status === 'ok' && cliQ.gemini ? (
                  <div className="space-y-1.5">
                    {cliQ.gemini.fiveHour && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span style={{ color: 'var(--lg-text-muted)' }}>5 小时剩余</span>
                          <span className="ea-tabular font-semibold" style={{ color: cliQ.gemini.fiveHour.remainingPercent <= 20 ? 'var(--lg-danger)' : 'var(--lg-text-primary)' }}>
                            {cliQ.gemini.fiveHour.remainingPercent}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--lg-content-pill)' }}>
                          <div
                            className="h-full rounded-full lg-progress-fill"
                            style={{
                              width: `${cliQ.gemini.fiveHour.remainingPercent}%`,
                              background: cliQ.gemini.fiveHour.remainingPercent <= 20 ? 'var(--lg-danger)' : 'var(--lg-blue)'
                            }}
                          />
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--lg-text-muted)' }}>
                          {formatIsoResetTime(cliQ.gemini.fiveHour.resetAt)}
                        </div>
                      </div>
                    )}
                    {cliQ.gemini.weekly && (
                      <div className="space-y-1 pt-0.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span style={{ color: 'var(--lg-text-muted)' }}>本周剩余</span>
                          <span className="ea-tabular font-semibold" style={{ color: cliQ.gemini.weekly.remainingPercent <= 20 ? 'var(--lg-danger)' : 'var(--lg-text-primary)' }}>
                            {cliQ.gemini.weekly.remainingPercent}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--lg-content-pill)' }}>
                          <div
                            className="h-full rounded-full lg-progress-fill"
                            style={{
                              width: `${cliQ.gemini.weekly.remainingPercent}%`,
                              background: cliQ.gemini.weekly.remainingPercent <= 20 ? 'var(--lg-danger)' : 'var(--lg-blue)'
                            }}
                          />
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--lg-text-muted)' }}>
                          {formatIsoResetTime(cliQ.gemini.weekly.resetAt)}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--lg-text-muted)' }}>5 小时已用</span>
                      <span className="ea-tabular font-medium">
                        {ag?.gemini.fiveHour.turns ?? 0} 轮 · ~{formatCompactTokens(ag?.gemini.fiveHour.tokens ?? 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--lg-text-muted)' }}>一周 (7天) 已用</span>
                      <span className="ea-tabular font-medium">
                        {ag?.gemini.weekly.turns ?? 0} 轮 · ~{formatCompactTokens(ag?.gemini.weekly.tokens ?? 0)}
                      </span>
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--lg-text-muted)' }}>
                      5h 窗口：{formatResetCountdown(ag?.gemini.fiveHour.oldestInWindowAt, 5)}
                    </div>
                  </>
                )}
              </div>

              {/* Claude / GPT Pool */}
              <div
                className="rounded-lg border p-2.5 space-y-2"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <div className="font-semibold text-[11px] flex items-center justify-between">
                  <span>Claude & GPT 模型池</span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded-md"
                    style={{
                      background: cliQ?.status === 'ok' ? 'var(--lg-blue-soft)' : 'var(--lg-content-subtle)',
                      color: cliQ?.status === 'ok' ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                    }}
                  >
                    {cliQ?.status === 'ok' ? 'CLI 实测' : '本机统计'}
                  </span>
                </div>
                {cliQ?.status === 'ok' && cliQ.claude ? (
                  <div className="space-y-1.5">
                    {cliQ.claude.fiveHour && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span style={{ color: 'var(--lg-text-muted)' }}>5 小时剩余</span>
                          <span className="ea-tabular font-semibold" style={{ color: cliQ.claude.fiveHour.remainingPercent <= 20 ? 'var(--lg-danger)' : 'var(--lg-text-primary)' }}>
                            {cliQ.claude.fiveHour.remainingPercent}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--lg-content-pill)' }}>
                          <div
                            className="h-full rounded-full lg-progress-fill"
                            style={{
                              width: `${cliQ.claude.fiveHour.remainingPercent}%`,
                              background: cliQ.claude.fiveHour.remainingPercent <= 20 ? 'var(--lg-danger)' : 'var(--lg-blue)'
                            }}
                          />
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--lg-text-muted)' }}>
                          {formatIsoResetTime(cliQ.claude.fiveHour.resetAt)}
                        </div>
                      </div>
                    )}
                    {cliQ.claude.weekly && (
                      <div className="space-y-1 pt-0.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span style={{ color: 'var(--lg-text-muted)' }}>本周剩余</span>
                          <span className="ea-tabular font-semibold" style={{ color: cliQ.claude.weekly.remainingPercent <= 20 ? 'var(--lg-danger)' : 'var(--lg-text-primary)' }}>
                            {cliQ.claude.weekly.remainingPercent}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--lg-content-pill)' }}>
                          <div
                            className="h-full rounded-full lg-progress-fill"
                            style={{
                              width: `${cliQ.claude.weekly.remainingPercent}%`,
                              background: cliQ.claude.weekly.remainingPercent <= 20 ? 'var(--lg-danger)' : 'var(--lg-blue)'
                            }}
                          />
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--lg-text-muted)' }}>
                          {formatIsoResetTime(cliQ.claude.weekly.resetAt)}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--lg-text-muted)' }}>5 小时已用</span>
                      <span className="ea-tabular font-medium">
                        {ag?.claude.fiveHour.turns ?? 0} 轮 · ~{formatCompactTokens(ag?.claude.fiveHour.tokens ?? 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--lg-text-muted)' }}>一周 (7天) 已用</span>
                      <span className="ea-tabular font-medium">
                        {ag?.claude.weekly.turns ?? 0} 轮 · ~{formatCompactTokens(ag?.claude.weekly.tokens ?? 0)}
                      </span>
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--lg-text-muted)' }}>
                      5h 窗口：{formatResetCountdown(ag?.claude.fiveHour.oldestInWindowAt, 5)}
                    </div>
                  </>
                )}
              </div>

              {ag?.lastRateLimitedAt && (
                <div
                  className="rounded-lg px-2.5 py-1.5 text-[11px]"
                  style={{ background: 'var(--lg-danger-soft)', color: 'var(--lg-danger)' }}
                >
                  最近触发过限额（429），可点击右上角刷新最新剩余百分比。
                </div>
              )}

              <div className="text-[10px] leading-relaxed" style={{ color: 'var(--lg-text-muted)' }}>
                {cliQ?.status === 'ok'
                  ? `数据来源：agy /usage 实时抓取（更新于 ${new Date(cliQ.fetchedAt).toLocaleTimeString()}），缓存 60 秒。`
                  : cliQ?.error
                    ? `CLI 抓取提示：${cliQ.error}`
                    : '点击右上角刷新可自动通过 agy /usage 获取精确剩余额度。'}
              </div>

              <div className="flex items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    void openAcpUsageTerminal()
                    setOpen(false)
                  }}
                  className="ea-focus lg-blue-btn flex-1 h-7 px-2.5 rounded-lg font-medium flex items-center justify-center gap-1 cursor-pointer"
                >
                  <TerminalWindow size={12} />
                  <span>打开终端 /usage</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    setSettingsOpen(true, 'usage')
                  }}
                  className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border font-medium cursor-pointer bg-white hover:bg-zinc-50"
                  style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
                >
                  详情
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {!quotaSnapshot || quotaSnapshot.providers.length === 0 ? (
                <div className="py-2 text-center" style={{ color: 'var(--lg-text-muted)' }}>
                  尚未启用第三方模型服务商
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto ea-scroll space-y-2 pr-0.5">
                  {quotaSnapshot.providers.map((pq) => (
                    <div
                      key={pq.providerId}
                      className="rounded-lg border p-2.5 space-y-1"
                      style={{ borderColor: 'var(--lg-border-hairline)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold truncate">{pq.providerName}</span>
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded-md shrink-0"
                          style={{
                            background:
                              pq.status === 'ok'
                                ? 'var(--lg-blue-soft)'
                                : 'var(--lg-content-subtle)',
                            color: pq.status === 'ok' ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                          }}
                        >
                          {pq.status === 'ok'
                            ? '接口实测'
                            : pq.status === 'no_key'
                              ? '未填密钥'
                              : pq.status === 'error'
                                ? '查询失败'
                                : '无余额接口'}
                        </span>
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--lg-text-secondary)' }}>
                        {pq.detailText}
                      </div>
                      <div className="flex items-center justify-between text-[10px] ea-tabular" style={{ color: 'var(--lg-text-muted)' }}>
                        <span>5h: {pq.localFiveHourTurns} 轮 / {formatCompactTokens(pq.localFiveHourTokens)}</span>
                        <span>7天: {pq.localWeeklyTurns} 轮 / {formatCompactTokens(pq.localWeeklyTokens)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  setSettingsOpen(true, 'usage')
                }}
                className="ea-focus lg-interactive w-full h-7 rounded-lg border font-medium cursor-pointer bg-white hover:bg-zinc-50"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
              >
                打开完整用量与额度面板
              </button>
            </div>
          )}
          </div>,
          document.body
        )}
    </div>
  )
}
