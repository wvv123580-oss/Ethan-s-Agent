import { useShallow } from 'zustand/react/shallow'
import React, { useEffect, useState } from 'react'
import { ArrowClockwise, ChartBar, Check, Copy, Gauge, TerminalWindow, Trash } from '@phosphor-icons/react'
import { useAppStore } from '../../stores/appStore'

function formatTokenNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`
  return n.toLocaleString('en-US')
}

export const UsageSettingsPanel: React.FC = () => {
  const { usageAnalytics, usageDays, quotaSnapshot, quotaLoading, refreshUsageAnalytics, refreshQuota, openAcpUsageTerminal, clearUsageRecords } = useAppStore(useShallow((state) => ({
    usageAnalytics: state.usageAnalytics,
    usageDays: state.usageDays,
    quotaSnapshot: state.quotaSnapshot,
    quotaLoading: state.quotaLoading,
    refreshUsageAnalytics: state.refreshUsageAnalytics,
    refreshQuota: state.refreshQuota,
    openAcpUsageTerminal: state.openAcpUsageTerminal,
    clearUsageRecords: state.clearUsageRecords
  })))

  const [copied, setCopied] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)

  useEffect(() => {
    void refreshUsageAnalytics(usageDays)
    void refreshQuota(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const daysOptions: Array<{ value: 7 | 30 | 0; label: string }> = [
    { value: 7, label: '近 7 天' },
    { value: 30, label: '近 30 天' },
    { value: 0, label: '全部记录' }
  ]

  const daily = usageAnalytics?.daily ?? []
  const maxDailyTokens = Math.max(1, ...daily.map((d) => d.totalTokens))
  const maxModelTokens = Math.max(1, ...(usageAnalytics?.byModel.map((m) => m.totalTokens) ?? [1]))

  const handleCopySummary = (): void => {
    if (!usageAnalytics) return
    const lines = [
      `Ethan's Agent 用量汇总（${usageDays === 0 ? '全部' : `近 ${usageDays} 天`}）`,
      `- 总用量：${usageAnalytics.totalTokens.toLocaleString('en-US')}（输入 ${usageAnalytics.totalInputTokens.toLocaleString('en-US')} / 输出 ${usageAnalytics.totalOutputTokens.toLocaleString('en-US')}）`,
      `- 对话轮次：${usageAnalytics.totalTurns} 次`,
      '',
      '按模型明细：',
      ...usageAnalytics.byModel.map(
        (m) => `- ${m.modelId} (${m.turns} 次)：${m.totalTokens.toLocaleString('en-US')}`
      )
    ]
    void navigator.clipboard.writeText(lines.join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="max-w-3xl space-y-5 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            用量统计
          </h2>
          <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
            汇总展示各模型与对话的消耗趋势；ACP 引擎（Google 反重力 / Codex）与未返回明细的接口按字符长度自动估算。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex p-0.5 rounded-lg border"
            style={{
              background: 'var(--lg-content-pill)',
              borderColor: 'var(--lg-border-hairline)'
            }}
          >
            {daysOptions.map((opt) => {
              const active = usageDays === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => void refreshUsageAnalytics(opt.value)}
                  className="ea-focus lg-interactive h-7 px-2.5 rounded-md font-medium cursor-pointer"
                  style={{
                    background: active ? 'var(--lg-content-surface)' : 'transparent',
                    color: active ? 'var(--lg-text-primary)' : 'var(--lg-text-muted)'
                  }}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            disabled={!usageAnalytics || usageAnalytics.totalTurns === 0}
            onClick={handleCopySummary}
            className="ea-focus lg-interactive h-8 px-3 rounded-lg border font-medium flex items-center gap-1.5 cursor-pointer bg-white hover:bg-zinc-50 disabled:opacity-40"
            style={{
              borderColor: 'var(--lg-border-hairline)',
              color: 'var(--lg-text-primary)'
            }}
          >
            {copied ? (
              <>
                <Check size={13} weight="bold" style={{ color: 'var(--lg-blue)' }} />
                <span>已复制</span>
              </>
            ) : (
              <>
                <Copy size={13} />
                <span>复制摘要</span>
              </>
            )}
          </button>

          {(usageAnalytics?.totalTurns ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => {
                if (!confirmClear) {
                  setConfirmClear(true)
                  setTimeout(() => setConfirmClear(false), 3000)
                } else {
                  setConfirmClear(false)
                  void clearUsageRecords()
                }
              }}
              className="ea-focus lg-interactive h-8 px-3 rounded-lg border font-medium flex items-center gap-1 cursor-pointer bg-white"
              style={{
                borderColor: confirmClear ? 'var(--lg-danger)' : 'var(--lg-border-hairline)',
                color: confirmClear ? 'var(--lg-danger)' : 'var(--lg-text-muted)'
              }}
            >
              <Trash size={13} />
              <span>{confirmClear ? '确认清空' : '清空记录'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Dual-Mode Quota & Balance Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* ACP Engines 5h & Weekly Pools */}
        <div className="lg-surface-card rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
              <Gauge size={14} style={{ color: 'var(--lg-blue)' }} aria-hidden="true" />
              <span>ACP 引擎额度（5 小时 / 一周）</span>
            </div>
            <button
              type="button"
              onClick={() => void openAcpUsageTerminal()}
              className="ea-focus lg-interactive h-6 px-2 rounded-md border flex items-center gap-1 text-[11px] font-medium cursor-pointer bg-white hover:bg-zinc-50"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-blue)' }}
              title="打开终端运行 agy，输入 /usage 查看官方实时剩余百分比"
            >
              <TerminalWindow size={11} />
              <span>终端 /usage</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[
              {
                title: 'Gemini 池',
                pool: quotaSnapshot?.antigravity.gemini,
                live5h: quotaSnapshot?.antigravity.cliQuota?.gemini?.fiveHour?.remainingPercent,
                liveWk: quotaSnapshot?.antigravity.cliQuota?.gemini?.weekly?.remainingPercent
              },
              {
                title: 'Claude 池',
                pool: quotaSnapshot?.antigravity.claude,
                live5h: quotaSnapshot?.antigravity.cliQuota?.claude?.fiveHour?.remainingPercent,
                liveWk: quotaSnapshot?.antigravity.cliQuota?.claude?.weekly?.remainingPercent
              },
              {
                title: 'Codex 池',
                pool: quotaSnapshot?.codex,
                live5h: quotaSnapshot?.codex?.cliQuota?.fiveHour?.remainingPercent,
                liveWk: quotaSnapshot?.codex?.cliQuota?.weekly?.remainingPercent
              }
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-lg p-2.5 space-y-1.5"
                style={{ background: 'var(--lg-content-subtle)' }}
              >
                <div className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                  {item.title}
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--lg-text-muted)' }}>5 小时</span>
                  <span className="ea-tabular font-medium">
                    {typeof item.live5h === 'number'
                      ? `剩余 ${item.live5h}%`
                      : `${item.pool?.fiveHour.turns ?? 0} 轮 · ~${formatTokenNum(item.pool?.fiveHour.tokens ?? 0)}`}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--lg-text-muted)' }}>一周</span>
                  <span className="ea-tabular font-medium">
                    {typeof item.liveWk === 'number'
                      ? `剩余 ${item.liveWk}%`
                      : `${item.pool?.weekly.turns ?? 0} 轮 · ~${formatTokenNum(item.pool?.weekly.tokens ?? 0)}`}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="text-[11px] leading-relaxed" style={{ color: 'var(--lg-text-muted)' }}>
            反重力通过 agy /usage、Codex 通过本机登录凭证自动抓取实时剩余百分比；未登录或离线时自动回退为本机 5 小时与 7 天滚动统计。
          </div>
        </div>

        {/* Third-Party API Live Balances */}
        <div className="lg-surface-card rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
              第三方 API 余额与额度
            </span>
            <button
              type="button"
              disabled={quotaLoading}
              onClick={() => void refreshQuota(true)}
              className="ea-focus lg-interactive h-6 px-2 rounded-md border flex items-center gap-1 text-[11px] font-medium cursor-pointer bg-white hover:bg-zinc-50 disabled:opacity-40"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
            >
              <ArrowClockwise size={11} className={quotaLoading ? 'animate-spin' : ''} />
              <span>刷新余额</span>
            </button>
          </div>

          {!quotaSnapshot || quotaSnapshot.providers.length === 0 ? (
            <div className="py-4 text-center" style={{ color: 'var(--lg-text-muted)' }}>
              暂无已启用的第三方模型服务商
            </div>
          ) : (
            <div className="space-y-2 max-h-40 overflow-y-auto ea-scroll pr-1">
              {quotaSnapshot.providers.map((pq) => (
                <div
                  key={pq.providerId}
                  className="rounded-lg px-2.5 py-2 space-y-0.5"
                  style={{ background: 'var(--lg-content-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate" style={{ color: 'var(--lg-text-primary)' }}>
                      {pq.providerName}
                    </span>
                    <span
                      className="text-[10px] shrink-0 font-medium"
                      style={{ color: pq.status === 'ok' ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
                    >
                      {pq.status === 'ok' ? '官方余额' : pq.status === 'no_key' ? '未填密钥' : '本机统计'}
                    </span>
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--lg-text-secondary)' }}>
                    {pq.detailText}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {
            label: '累计总用量',
            value: formatTokenNum(usageAnalytics?.totalTokens ?? 0),
            sub: `${usageAnalytics?.totalTurns ?? 0} 轮对话`,
            highlight: true
          },
          {
            label: '输入上下文',
            value: formatTokenNum(usageAnalytics?.totalInputTokens ?? 0),
            sub: '提问与参考内容'
          },
          {
            label: '模型输出',
            value: formatTokenNum(usageAnalytics?.totalOutputTokens ?? 0),
            sub: '回答与工具调用'
          },
          {
            label: '活跃模型数',
            value: String(usageAnalytics?.byModel.length ?? 0),
            sub:
              (usageAnalytics?.estimatedTurns ?? 0) > 0
                ? `含 ${usageAnalytics?.estimatedTurns} 轮估算`
                : '全部为实测统计'
          }
        ].map((kpi) => (
          <div key={kpi.label} className="lg-surface-card rounded-xl p-3.5 space-y-1">
            <div style={{ color: 'var(--lg-text-muted)' }}>{kpi.label}</div>
            <div
              className="text-lg font-semibold ea-tabular tracking-tight"
              style={{ color: kpi.highlight ? 'var(--lg-blue)' : 'var(--lg-text-primary)' }}
            >
              {kpi.value}
            </div>
            <div style={{ color: 'var(--lg-text-muted)' }}>{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Daily Trend Bar Chart (Pure SVG) */}
      <div className="lg-surface-card rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--lg-text-primary)' }}>
            <ChartBar size={14} style={{ color: 'var(--lg-blue)' }} aria-hidden="true" />
            <span>每日消耗趋势</span>
          </div>
          <span style={{ color: 'var(--lg-text-muted)' }}>单位：Tokens</span>
        </div>

        {daily.length === 0 || (usageAnalytics?.totalTokens ?? 0) === 0 ? (
          <div
            className="h-36 rounded-lg border flex items-center justify-center"
            style={{
              background: 'var(--lg-content-subtle)',
              borderColor: 'var(--lg-border-hairline)',
              color: 'var(--lg-text-muted)'
            }}
          >
            当前时间范围内暂无对话记录，发起对话后将自动统计
          </div>
        ) : (
          <div className="space-y-2">
            <svg viewBox={`0 0 ${Math.max(daily.length * 28, 280)} 110`} className="w-full h-32 overflow-visible">
              {daily.map((pt, i) => {
                const barW = Math.min(18, Math.max(8, Math.floor(220 / Math.max(daily.length, 1))))
                const gap = (Math.max(daily.length * 28, 280) - daily.length * barW) / Math.max(daily.length, 1)
                const x = i * (barW + gap) + gap / 2
                const h = pt.totalTokens > 0 ? Math.max(4, Math.round((pt.totalTokens / maxDailyTokens) * 84)) : 2
                const y = 94 - h
                return (
                  <g key={pt.date}>
                    <title>{`${pt.date}\n总计: ${pt.totalTokens.toLocaleString('en-US')} (${pt.turns} 轮)\n输入: ${pt.inputTokens.toLocaleString('en-US')} / 输出: ${pt.outputTokens.toLocaleString('en-US')}`}</title>
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={3}
                      fill={pt.totalTokens > 0 ? '#D97757' : '#EAE6DC'}
                      opacity={pt.totalTokens > 0 ? 0.88 : 0.7}
                    />
                  </g>
                )
              })}
              <line x1="0" y1="96" x2="100%" y2="96" stroke="#E8E8EC" strokeWidth="1" />
            </svg>
            <div className="flex items-center justify-between text-[11px] ea-tabular" style={{ color: 'var(--lg-text-muted)' }}>
              <span>{daily[0]?.date}</span>
              <span>{daily[daily.length - 1]?.date}</span>
            </div>
          </div>
        )}
      </div>

      {/* Model Breakdown & Top Sessions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="lg-surface-card rounded-xl p-4 space-y-3">
          <div className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            按模型分布
          </div>
          {(usageAnalytics?.byModel.length ?? 0) === 0 ? (
            <div style={{ color: 'var(--lg-text-muted)' }}>暂无模型用量记录</div>
          ) : (
            <div className="space-y-2.5">
              {usageAnalytics!.byModel.map((m) => {
                const pct = Math.max(4, Math.round((m.totalTokens / maxModelTokens) * 100))
                return (
                  <div key={`${m.engineType}:${m.providerId}:${m.modelId}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium" style={{ color: 'var(--lg-text-primary)' }}>
                        {m.modelId}
                      </span>
                      <span className="ea-tabular shrink-0" style={{ color: 'var(--lg-text-secondary)' }}>
                        {formatTokenNum(m.totalTokens)} · {m.turns} 轮
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--lg-content-pill)' }}>
                      <div
                        className="h-full rounded-full lg-progress-fill"
                        style={{
                          width: `${pct}%`,
                          background:
                            m.engineType === 'antigravity-acp' || m.engineType === 'codex-acp'
                              ? 'var(--lg-blue)'
                              : 'var(--lg-ink)'
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="lg-surface-card rounded-xl p-4 space-y-3">
          <div className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            高频消耗对话
          </div>
          {(usageAnalytics?.topSessions.length ?? 0) === 0 ? (
            <div style={{ color: 'var(--lg-text-muted)' }}>暂无对话统计</div>
          ) : (
            <div className="space-y-2">
              {usageAnalytics!.topSessions.map((s) => (
                <div
                  key={s.sessionId}
                  className="flex items-center justify-between gap-2 py-1 border-b last:border-b-0"
                  style={{ borderColor: 'var(--lg-border-hairline)' }}
                >
                  <span className="truncate" style={{ color: 'var(--lg-text-primary)' }}>
                    {s.sessionTitle}
                  </span>
                  <span className="ea-tabular shrink-0" style={{ color: 'var(--lg-text-muted)' }}>
                    {formatTokenNum(s.totalTokens)} ({s.turns} 轮)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
