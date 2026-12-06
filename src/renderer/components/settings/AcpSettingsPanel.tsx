import { useShallow } from 'zustand/react/shallow'
import React, { useEffect, useState } from 'react'
import {
  ArrowSquareOut,
  CaretRight,
  DownloadSimple,
  FolderOpen,
  MagnifyingGlass,
  PlugsConnected
} from '@phosphor-icons/react'
import type { AcpEngineType } from '../../../shared/types/acp'
import { useAppStore } from '../../stores/appStore'
import { GoogleErrorCard } from '../chat/GoogleErrorCard'
import { CustomCheckbox } from '../ui/CustomCheckbox'

export const AcpSettingsPanel: React.FC = () => {
  const { settings, activeSession, acpState, codexAcpState, mcpServers, updateSettings, checkAcpCli, connectAcp, disconnectAcp, launchAntigravityDesktop, installOfficialAgyCli } = useAppStore(useShallow((state) => ({
    settings: state.settings,
    activeSession: state.activeSession,
    acpState: state.acpState,
    codexAcpState: state.codexAcpState,
    mcpServers: state.mcpServers,
    updateSettings: state.updateSettings,
    checkAcpCli: state.checkAcpCli,
    connectAcp: state.connectAcp,
    disconnectAcp: state.disconnectAcp,
    launchAntigravityDesktop: state.launchAntigravityDesktop,
    installOfficialAgyCli: state.installOfficialAgyCli
  })))

  const [selectedEngine, setSelectedEngine] = useState<AcpEngineType>(
    activeSession?.engineType === 'codex-acp' ? 'codex-acp' : 'antigravity-acp'
  )
  const isCodex = selectedEngine === 'codex-acp'
  const currentState = isCodex ? codexAcpState : acpState
  const currentCfg = isCodex
    ? (settings?.codexAcp ?? { command: 'codex-acp', args: [], forwardMcpServers: true })
    : (settings?.acp ?? { command: 'agy', args: ['acp'], forwardMcpServers: true })

  const cfgCommand = currentCfg.command
  const cfgArgsText = currentCfg.args.join(' ')
  const cfgForwardMcp = currentCfg.forwardMcpServers

  const [command, setCommand] = useState(cfgCommand)
  const [argsText, setArgsText] = useState(cfgArgsText)
  const [forwardMcp, setForwardMcp] = useState(cfgForwardMcp)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [installingCli, setInstallingCli] = useState(false)
  const [installLog, setInstallLog] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)

  useEffect(() => {
    setCommand(cfgCommand)
    setArgsText(cfgArgsText)
    setForwardMcp(cfgForwardMcp)
    setInstallLog(null)
  }, [selectedEngine, cfgCommand, cfgArgsText, cfgForwardMcp])

  const handleSave = async (): Promise<void> => {
    const parsedArgs = argsText
      .trim()
      .split(/\s+/)
      .filter(Boolean)
    if (isCodex) {
      await updateSettings({
        codexAcp: {
          command: command.trim() || 'codex-acp',
          args: parsedArgs,
          forwardMcpServers: forwardMcp
        }
      })
    } else {
      await updateSettings({
        acp: {
          command: command.trim() || 'agy',
          args: parsedArgs.length > 0 ? parsedArgs : ['acp'],
          forwardMcpServers: forwardMcp
        }
      })
    }
    setSavedNotice(true)
    setTimeout(() => setSavedNotice(false), 1800)
  }

  const handlePickBinary = async (): Promise<void> => {
    const picked = await window.api.acp.pickBinary(selectedEngine)
    if (picked) setCommand(picked)
  }

  const handleRescan = async (): Promise<void> => {
    setBusy(true)
    try {
      await checkAcpCli(selectedEngine)
    } finally {
      setBusy(false)
    }
  }

  const handleConnect = async (): Promise<void> => {
    setBusy(true)
    try {
      await handleSave()
      await connectAcp(selectedEngine)
    } finally {
      setBusy(false)
    }
  }

  const handleInstallCli = async (): Promise<void> => {
    setInstallingCli(true)
    setInstallLog(
      isCodex
        ? '正在通过 npm 全局安装 @agentclientprotocol/codex-acp...'
        : '正在安装 Google 官方反重力组件...'
    )
    try {
      const res = await installOfficialAgyCli(selectedEngine)
      setInstallLog(res.output || (res.ok ? '安装完成并已自动识别！' : '安装未完成'))
    } finally {
      setInstallingCli(false)
    }
  }

  const isConnected = currentState?.status === 'connected'
  const isConnecting = currentState?.status === 'connecting'
  const desktop = !isCodex ? currentState?.discovery?.desktop : undefined
  const enabledMcp = mcpServers.filter((m) => m.config.enabled)

  const modelOption = currentState?.configOptions.find(
    (o) => o.category === 'model' || o.id === 'model'
  )
  const thoughtOption = currentState?.configOptions.find(
    (o) =>
      o.category === 'thought_level' ||
      o.id === 'thought_level' ||
      o.id === 'reasoning_effort' ||
      o.id === 'effort'
  )

  return (
    <div className="max-w-2xl space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            ACP 本地智能体引擎
          </h2>
          <p className="mt-1 leading-relaxed" style={{ color: 'var(--lg-text-muted)' }}>
            统一管理 Google 反重力 (agy ACP) 与 OpenAI Codex ACP，自动发现模型、思考深度与扩展工具。
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleRescan()}
          className="ea-focus lg-interactive h-8 px-3 rounded-lg border bg-white flex items-center gap-1.5 font-medium cursor-pointer hover:bg-zinc-50"
          style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
        >
          <MagnifyingGlass size={13} aria-hidden="true" />
          <span>{busy ? '检测中...' : '重新检测'}</span>
        </button>
      </div>

      {/* ACP Engine Switcher */}
      <div
        className="relative inline-grid grid-cols-2 p-0.5 rounded-xl border w-full max-w-md"
        style={{ background: 'var(--lg-content-pill)', borderColor: 'var(--lg-border-hairline)' }}
        role="tablist"
        aria-label="选择 ACP 引擎"
      >
        <div
          aria-hidden="true"
          className="lg-tab-pill absolute top-0.5 bottom-0.5 left-0.5 rounded-lg bg-white pointer-events-none"
          style={{
            width: 'calc(50% - 2px)',
            transform: isCodex ? 'translateX(100%)' : 'translateX(0%)',
            boxShadow: 'var(--lg-shadow-xs)'
          }}
        />
        <button
          type="button"
          role="tab"
          aria-selected={!isCodex}
          onClick={() => setSelectedEngine('antigravity-acp')}
          className="ea-focus relative z-10 h-8 px-3 rounded-lg flex items-center justify-center gap-2 font-medium cursor-pointer"
          style={{ color: !isCodex ? 'var(--lg-text-primary)' : 'var(--lg-text-muted)' }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{
              background:
                acpState?.status === 'connected'
                  ? 'var(--lg-blue)'
                  : acpState?.cliDetected
                    ? 'var(--lg-ink)'
                    : 'var(--lg-border-strong)'
            }}
          />
          <span>Google 反重力 ACP</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={isCodex}
          onClick={() => setSelectedEngine('codex-acp')}
          className="ea-focus relative z-10 h-8 px-3 rounded-lg flex items-center justify-center gap-2 font-medium cursor-pointer"
          style={{ color: isCodex ? 'var(--lg-text-primary)' : 'var(--lg-text-muted)' }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{
              background:
                codexAcpState?.status === 'connected'
                  ? 'var(--lg-blue)'
                  : codexAcpState?.cliDetected
                    ? 'var(--lg-ink)'
                    : 'var(--lg-border-strong)'
            }}
          />
          <span>Codex ACP</span>
        </button>
      </div>

      {/* Unified Calm Status Card */}
      <div
        className="rounded-xl border p-5 space-y-4 bg-white"
        style={{ borderColor: isConnected ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${isConnecting ? 'lg-pulse-dot' : ''}`}
              style={{
                background: isConnected
                  ? 'var(--lg-blue)'
                  : currentState?.cliDetected
                    ? 'var(--lg-ink)'
                    : 'var(--lg-border-strong)'
              }}
            />
            <div>
              <div className="text-sm font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                {isConnected
                  ? `${isCodex ? 'Codex ACP' : 'Google 反重力'} 已连接，可直接使用`
                  : isConnecting
                    ? '正在自动连接...'
                    : currentState?.cliDetected
                      ? '已检测到本机组件，随时可连接'
                      : `尚未检测到 ${isCodex ? 'codex-acp' : 'agy'} 连接组件`}
              </div>
              <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                {isCodex
                  ? currentState?.cliDetected
                    ? `已识别 codex-acp${currentState.cliVersion ? ` (${currentState.cliVersion})` : ''} · 使用本机 Codex / OpenAI 登录态`
                    : '安装 @agentclientprotocol/codex-acp 并完成 Codex 登录即可开箱使用'
                  : desktop?.detected
                    ? `已识别本机 Antigravity 客户端${desktop.version ? ` (v${desktop.version})` : ''}`
                    : '若尚未登录 Google 账号，请先打开 Antigravity 客户端完成登录'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {desktop?.detected && !isCodex && (
              <button
                type="button"
                onClick={() => void launchAntigravityDesktop()}
                className="ea-focus lg-interactive h-8 px-3 rounded-lg border bg-white flex items-center gap-1.5 font-medium cursor-pointer hover:bg-zinc-50"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
              >
                <ArrowSquareOut size={13} aria-hidden="true" />
                <span>打开客户端</span>
              </button>
            )}

            {isConnected ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void disconnectAcp(selectedEngine)}
                className="ea-focus lg-interactive h-8 px-3 rounded-lg border bg-white font-medium cursor-pointer hover:bg-red-50"
                style={{ borderColor: '#FECACA', color: 'var(--lg-danger)' }}
              >
                断开连接
              </button>
            ) : currentState?.cliDetected ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConnect()}
                className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg flex items-center gap-1.5 font-medium cursor-pointer disabled:opacity-50"
              >
                <PlugsConnected size={13} aria-hidden="true" />
                <span>{busy ? '连接中...' : '立即连接'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={installingCli}
                onClick={() => void handleInstallCli()}
                className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg flex items-center gap-1.5 font-medium cursor-pointer disabled:opacity-50"
              >
                <DownloadSimple size={13} aria-hidden="true" />
                <span>{installingCli ? '正在安装...' : isCodex ? '一键安装 Codex ACP' : '一键自动安装'}</span>
              </button>
            )}
          </div>
        </div>

        {installLog && (
          <pre
            className="rounded-lg border p-3 ea-mono text-xs overflow-x-auto ea-scroll whitespace-pre-wrap"
            style={{
              background: 'var(--lg-content-subtle)',
              borderColor: 'var(--lg-border-hairline)',
              color: 'var(--lg-text-secondary)'
            }}
          >
            {installLog}
          </pre>
        )}

        {/* Discovered Models & Thinking Preview */}
        {(modelOption || thoughtOption) && (
          <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--lg-border-hairline)' }}>
            {modelOption && modelOption.options.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
                  账号下可用模型 ({modelOption.options.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {modelOption.options.map((choice) => {
                    const active = choice.value === modelOption.currentValue
                    return (
                      <span
                        key={choice.value}
                        className="px-2.5 py-1 rounded-lg border text-xs"
                        style={{
                          background: active ? 'var(--lg-blue-soft)' : 'var(--lg-content-subtle)',
                          borderColor: active ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)',
                          color: active ? 'var(--lg-blue)' : 'var(--lg-text-primary)'
                        }}
                      >
                        {choice.name}
                      </span>
                    )
                  })}
                </div>
              </div>
            )}

            {thoughtOption && thoughtOption.options.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
                  支持的思考深度
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {thoughtOption.options.map((choice) => (
                    <span
                      key={choice.value}
                      className="px-2.5 py-1 rounded-lg border text-xs"
                      style={{
                        background: 'var(--lg-content-subtle)',
                        borderColor: 'var(--lg-border-hairline)',
                        color: 'var(--lg-text-secondary)'
                      }}
                    >
                      {choice.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {currentState?.error && <GoogleErrorCard error={currentState.error} />}

      {/* Collapsible Advanced Settings (Hidden from Beginners by Default) */}
      <div
        className="rounded-xl border overflow-hidden"
        style={{ background: 'var(--lg-content-subtle)', borderColor: 'var(--lg-border-hairline)' }}
      >
        <button
          type="button"
          onClick={() => setAdvancedOpen(!advancedOpen)}
          aria-expanded={advancedOpen}
          className="ea-focus w-full px-4 py-3 flex items-center justify-between text-xs font-medium cursor-pointer hover:bg-zinc-100/70"
          style={{ color: 'var(--lg-text-secondary)' }}
        >
          <span>高级设置（自定义程序路径与扩展共享）</span>
          <CaretRight
            size={13}
            className={`transition-transform duration-200 ${advancedOpen ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
        </button>

        <div className="lg-accordion" data-open={advancedOpen}>
          <div className="lg-accordion-inner">
            <div
              className="px-4 pb-4 pt-3 border-t space-y-3.5 bg-white"
              style={{ borderColor: 'var(--lg-border-hairline)' }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label className="font-medium block" style={{ color: 'var(--lg-text-secondary)' }}>
                    程序路径（默认自动识别）
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={command}
                      onChange={(e) => setCommand(e.target.value)}
                      placeholder={isCodex ? 'codex-acp' : 'agy'}
                      className="ea-focus ea-mono flex-1 h-8 px-2.5 rounded-lg border bg-white"
                      style={{ borderColor: 'var(--lg-border-hairline)' }}
                    />
                    <button
                      type="button"
                      onClick={() => void handlePickBinary()}
                      className="ea-focus lg-interactive h-8 px-2.5 rounded-lg border bg-white flex items-center gap-1 cursor-pointer hover:bg-zinc-50"
                      style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
                    >
                      <FolderOpen size={13} aria-hidden="true" />
                      <span>浏览</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="font-medium block" style={{ color: 'var(--lg-text-secondary)' }}>
                    启动参数
                  </label>
                  <input
                    type="text"
                    value={argsText}
                    onChange={(e) => setArgsText(e.target.value)}
                    placeholder={isCodex ? '(留空即可)' : 'acp'}
                    className="ea-focus ea-mono w-full h-8 px-2.5 rounded-lg border bg-white"
                    style={{ borderColor: 'var(--lg-border-hairline)' }}
                  />
                </div>
              </div>

              <CustomCheckbox
                checked={forwardMcp}
                onChange={setForwardMcp}
                label={`自动共享已启用的扩展工具 (${enabledMcp.length} 个)`}
              />

              <div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSave()}
                  className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg font-medium cursor-pointer"
                >
                  {savedNotice ? '已保存' : '保存设置'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
