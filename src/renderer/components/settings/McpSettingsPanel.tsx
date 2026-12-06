import { useShallow } from 'zustand/react/shallow'
import { parseCommandArguments } from '../../utils/command-arguments'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowClockwise,
  ArrowSquareOut,
  CaretRight,
  Check,
  DownloadSimple,
  Globe,
  MagnifyingGlass,
  Plug,
  PlugsConnected,
  Plus,
  Storefront,
  Trash,
  Wrench
} from '@phosphor-icons/react'
import {
  MCP_MARKETPLACE_CATALOG,
  MCP_MARKETPLACE_CATEGORIES,
  type McpMarketCategory,
  type McpMarketItem
} from '../../../shared/marketplace-catalog'
import type { McpServerConfig, McpTransportType } from '../../../shared/types/mcp'
import { useAppStore } from '../../stores/appStore'
import { CustomCheckbox } from '../ui/CustomCheckbox'
import { CustomSelect } from '../ui/CustomSelect'

function parseKeyValueLines(raw: string, preferredSep: '=' | ':' = '='): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const primaryIdx = trimmed.indexOf(preferredSep)
    const fallbackIdx = trimmed.indexOf(preferredSep === '=' ? ':' : '=')
    const sep = primaryIdx >= 0 ? primaryIdx : fallbackIdx
    if (sep > 0) {
      const k = trimmed.slice(0, sep).trim()
      const v = trimmed.slice(sep + 1).trim()
      if (k) out[k] = v
    }
  }
  return out
}

function formatKeyValueLines(rec?: Record<string, string>, sep = '='): string {
  if (!rec) return ''
  return Object.entries(rec)
    .map(([k, v]) => `${k}${sep}${v}`)
    .join('\n')
}

export const McpSettingsPanel: React.FC = () => {
  const { mcpServers, saveMcpServer, deleteMcpServer, connectMcpServer, disconnectMcpServer } = useAppStore(useShallow((state) => ({
    mcpServers: state.mcpServers,
    saveMcpServer: state.saveMcpServer,
    deleteMcpServer: state.deleteMcpServer,
    connectMcpServer: state.connectMcpServer,
    disconnectMcpServer: state.disconnectMcpServer
  })))

  const [editingId, setEditingId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [transport, setTransport] = useState<McpTransportType>('stdio')
  const [command, setCommand] = useState('npx')
  const [argsText, setArgsText] = useState('')
  const [envText, setEnvText] = useState('')
  const [url, setUrl] = useState('')
  const [headersText, setHeadersText] = useState('')
  const [autoConnect, setAutoConnect] = useState(true)
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)
  const [expandedToolsId, setExpandedToolsId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'market' | 'installed'>('market')
  const [marketQuery, setMarketQuery] = useState('')
  const [marketCategory, setMarketCategory] = useState<'全部' | McpMarketCategory>('全部')
  const [configuringMarketId, setConfiguringMarketId] = useState<string | null>(null)
  const [configDraft, setConfigDraft] = useState<Record<string, string>>({})
  const [installingMarketId, setInstallingMarketId] = useState<string | null>(null)
  const [liveMcpItems, setLiveMcpItems] = useState<McpMarketItem[]>(MCP_MARKETPLACE_CATALOG)
  const [mcpLoading, setMcpLoading] = useState(false)
  const [mcpSourceLabel, setMcpSourceLabel] = useState('正在连接在线 MCP 商场...')
  const [mcpOnline, setMcpOnline] = useState(false)
  const [mcpFetchError, setMcpFetchError] = useState<string | undefined>(undefined)

  const loadLiveMcps = useCallback(async (queryText: string, forceRefresh = false) => {
    setMcpLoading(true)
    try {
      const res = await window.api.marketplace.fetchMcps({
        query: queryText.trim() || undefined,
        forceRefresh
      })
      setLiveMcpItems(res.items)
      setMcpSourceLabel(res.sourceLabel)
      setMcpOnline(res.online)
      setMcpFetchError(res.error)
    } catch {
      setLiveMcpItems(MCP_MARKETPLACE_CATALOG)
      setMcpSourceLabel('内置精选（离线兜底）')
      setMcpOnline(false)
    } finally {
      setMcpLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadLiveMcps(marketQuery, false)
    }, marketQuery.trim() ? 320 : 0)
    return () => clearTimeout(timer)
  }, [marketQuery, loadLiveMcps])

  const filteredMcpCatalog = useMemo(() => {
    const q = marketQuery.trim().toLowerCase()
    return liveMcpItems.filter((item) => {
      if (marketCategory !== '全部' && item.category !== marketCategory) return false
      if (!q) return true
      return (
        item.title.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      )
    })
  }, [liveMcpItems, marketQuery, marketCategory])

  const startInstallMarketMcp = (item: McpMarketItem): void => {
    if (item.configFields && item.configFields.length > 0 && configuringMarketId !== item.id) {
      const defaults: Record<string, string> = {}
      for (const f of item.configFields) {
        defaults[f.key] = f.defaultValue ?? ''
      }
      setConfigDraft(defaults)
      setConfiguringMarketId(item.id)
      return
    }
    void commitInstallMarketMcp(item)
  }

  const commitInstallMarketMcp = async (item: McpMarketItem): Promise<void> => {
    if (installingMarketId) return
    const missing = item.configFields?.find(field => field.required && !(configDraft[field.key] ?? field.defaultValue ?? '').trim())
    if (missing) { setMcpFetchError(`请填写 ${missing.label}`); return }
    setMcpFetchError(undefined)
    setInstallingMarketId(item.id)
    try {
      const args = [...(item.args ?? [])]
      const env: Record<string, string> = { ...(item.env ?? {}) }
      for (const field of item.configFields ?? []) {
        const val = (configDraft[field.key] ?? field.defaultValue ?? '').trim()
        if (field.target === 'env' && val) {
          env[field.key] = val
        } else if (field.target === 'arg' && typeof field.argIndex === 'number' && val) {
          args[field.argIndex] = val
        }
      }
      const config: McpServerConfig = {
        id: `mcp_${item.name.replace(/[^a-z0-9_-]/gi, '_')}_${Date.now().toString(36)}`,
        name: item.title,
        transport: item.transport,
        command: item.command,
        args: item.transport === 'stdio' ? args : undefined,
        env: Object.keys(env).length > 0 ? env : undefined,
        url: item.url,
        enabled: true,
        autoConnect: true,
        description: item.description
      }
      const saved = await saveMcpServer(config)
      setConfiguringMarketId(null)
      setConfigDraft({})
      await connectMcpServer(saved.config.id)
    } catch (error) {
      setMcpFetchError(error instanceof Error ? error.message : String(error))
    } finally {
      setInstallingMarketId(null)
    }
  }

  const openNewForm = (preset?: Partial<McpServerConfig>): void => {
    setEditingId(null)
    setName(preset?.name ?? '')
    setTransport(preset?.transport ?? 'stdio')
    setCommand(preset?.command ?? 'npx')
    setArgsText(JSON.stringify(preset?.args ?? []))
    setEnvText(formatKeyValueLines(preset?.env, '='))
    setUrl(preset?.url ?? '')
    setHeadersText(formatKeyValueLines(preset?.headers, ': '))
    setAutoConnect(preset?.autoConnect ?? true)
    setDescription(preset?.description ?? '')
    setFormOpen(true)
  }

  const openEditForm = (cfg: McpServerConfig): void => {
    setEditingId(cfg.id)
    setName(cfg.name)
    setTransport(cfg.transport)
    setCommand(cfg.command ?? '')
    setArgsText(JSON.stringify(cfg.args ?? []))
    setEnvText(formatKeyValueLines(cfg.env, '='))
    setUrl(cfg.url ?? '')
    setHeadersText(formatKeyValueLines(cfg.headers, ': '))
    setAutoConnect(cfg.autoConnect)
    setDescription(cfg.description ?? '')
    setFormOpen(true)
  }

  const handleSave = async (connectAfter: boolean): Promise<void> => {
    if (!name.trim() || saving) return
    setSaving(true)
    try {
      const parsedArgs = transport === 'stdio' ? parseCommandArguments(argsText) : []

      const config: McpServerConfig = {
        id: editingId ?? `mcp_${Date.now().toString(36)}`,
        name: name.trim(),
        transport,
        command: transport === 'stdio' ? command.trim() : undefined,
        args: transport === 'stdio' ? parsedArgs : undefined,
        env: transport === 'stdio' ? parseKeyValueLines(envText, '=') : undefined,
        url: transport !== 'stdio' ? url.trim() : undefined,
        headers: transport !== 'stdio' ? parseKeyValueLines(headersText, ':') : undefined,
        enabled: true,
        autoConnect,
        description: description.trim() || undefined
      }

      const saved = await saveMcpServer(config)
      setFormOpen(false)
      if (connectAfter) {
        await connectMcpServer(saved.config.id)
      }
    } catch (error) {
      useAppStore.getState().showToast(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-3xl space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            MCP 扩展工具与服务商场
          </h2>
          <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
            在商场一键搜索安装常用 MCP 服务，或自定义连接本地命令行 / 远程 HTTP 扩展工具。
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setViewMode('installed')
            openNewForm()
          }}
          className="ea-focus lg-blue-btn h-8 px-3 rounded-lg flex items-center gap-1.5 font-medium cursor-pointer"
        >
          <Plus size={13} weight="bold" aria-hidden="true" />
          <span>自定义 MCP</span>
        </button>
      </div>

      {/* Segmented Switcher: MCP Marketplace vs Installed */}
      <div
        className="inline-flex items-center p-1 rounded-xl border gap-1"
        style={{
          background: 'var(--lg-content-subtle)',
          borderColor: 'var(--lg-border-hairline)'
        }}
      >
        <button
          type="button"
          onClick={() => setViewMode('market')}
          className="ea-focus lg-interactive h-7 px-3 rounded-lg flex items-center gap-1.5 font-medium cursor-pointer"
          style={{
            background: viewMode === 'market' ? '#FFFFFF' : 'transparent',
            color: viewMode === 'market' ? '#111111' : 'var(--lg-text-muted)',
            boxShadow: viewMode === 'market' ? 'var(--lg-shadow-xs)' : undefined
          }}
        >
          <Storefront size={13} aria-hidden="true" />
          <span>在线 MCP 商场 ({liveMcpItems.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode('installed')}
          className="ea-focus lg-interactive h-7 px-3 rounded-lg flex items-center gap-1.5 font-medium cursor-pointer"
          style={{
            background: viewMode === 'installed' ? '#FFFFFF' : 'transparent',
            color: viewMode === 'installed' ? '#111111' : 'var(--lg-text-muted)',
            boxShadow: viewMode === 'installed' ? 'var(--lg-shadow-xs)' : undefined
          }}
        >
          <Plug size={13} aria-hidden="true" />
          <span>已安装服务 ({mcpServers.length})</span>
        </button>
      </div>

      {/* MCP MARKETPLACE VIEW */}
      {viewMode === 'market' && (
        <div className="space-y-4">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0" style={{ color: 'var(--lg-text-muted)' }}>
                <Globe
                  size={13}
                  style={{ color: mcpOnline ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
                  className="shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">
                  {mcpLoading ? '正在实时检索全网 MCP 注册表...' : `实时来源：${mcpSourceLabel}`}
                </span>
                {mcpFetchError && !mcpLoading && (
                  <span style={{ color: 'var(--lg-warning)' }}>· {mcpFetchError}</span>
                )}
              </div>
              <button
                type="button"
                disabled={mcpLoading}
                onClick={() => void loadLiveMcps(marketQuery, true)}
                className="ea-focus inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-white hover:bg-zinc-50 cursor-pointer disabled:opacity-50 shrink-0"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
              >
                <ArrowClockwise size={11} className={mcpLoading ? 'animate-spin' : ''} aria-hidden="true" />
                <span>刷新在线列表</span>
              </button>
            </div>

            <div
              className="flex items-center gap-2 h-9 px-3 rounded-xl border bg-white"
              style={{ borderColor: 'var(--lg-border-hairline)' }}
            >
              <MagnifyingGlass size={14} style={{ color: 'var(--lg-text-muted)' }} aria-hidden="true" />
              <input
                type="text"
                value={marketQuery}
                onChange={(e) => setMarketQuery(e.target.value)}
                placeholder="实时搜索全网 MCP（如：github、playwright、postgres、notion、fetch）..."
                className="w-full bg-transparent focus:outline-none text-xs"
                style={{ color: 'var(--lg-text-primary)' }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {MCP_MARKETPLACE_CATEGORIES.map((cat) => {
                const active = marketCategory === cat
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setMarketCategory(cat)}
                    className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border font-medium cursor-pointer"
                    style={{
                      background: active ? '#111111' : '#FFFFFF',
                      borderColor: active ? '#111111' : 'var(--lg-border-hairline)',
                      color: active ? '#FFFFFF' : 'var(--lg-text-secondary)'
                    }}
                  >
                    {cat}
                  </button>
                )
              })}
            </div>
          </div>

          {filteredMcpCatalog.length === 0 ? (
            <div
              className="rounded-xl border p-8 text-center"
              style={{
                background: 'var(--lg-content-subtle)',
                borderColor: 'var(--lg-border-hairline)',
                color: 'var(--lg-text-muted)'
              }}
            >
              没有找到匹配的 MCP 服务，试试其他关键词或点击右上角「自定义 MCP」。
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredMcpCatalog.map((item) => {
                const installed = mcpServers.find(
                  (s) =>
                    s.config.name.toLowerCase() === item.title.toLowerCase() ||
                    s.config.name.toLowerCase() === item.name.toLowerCase()
                )
                const isConfiguring = configuringMarketId === item.id
                const isInstalling = installingMarketId === item.id

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border bg-white p-3.5 flex flex-col justify-between gap-2.5"
                    style={{
                      borderColor: isConfiguring ? '#111111' : 'var(--lg-border-hairline)'
                    }}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div
                            className="font-semibold text-sm flex items-center gap-1.5"
                            style={{ color: 'var(--lg-text-primary)' }}
                          >
                            <Plug size={13} style={{ color: 'var(--lg-blue)' }} aria-hidden="true" />
                            <span className="truncate">{item.title}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] flex items-center gap-1.5 flex-wrap" style={{ color: 'var(--lg-text-muted)' }}>
                            <span>{item.category} · {item.author}</span>
                            {item.version && <span className="ea-mono">v{item.version}</span>}
                            {item.sourceUrl && (
                              <button
                                type="button"
                                onClick={() => void window.api.shell.openExternal(item.sourceUrl!)}
                                className="inline-flex items-center gap-0.5 hover:underline cursor-pointer"
                                style={{ color: 'var(--lg-blue)' }}
                                title="在浏览器查看主页或仓库"
                              >
                                <ArrowSquareOut size={11} aria-hidden="true" />
                                <span>主页</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {installed ? (
                          <button
                            type="button"
                            onClick={() => setViewMode('installed')}
                            className="ea-focus lg-interactive shrink-0 h-7 px-2.5 rounded-lg border font-medium cursor-pointer"
                            style={{
                              background: 'var(--lg-blue-soft)',
                              borderColor: 'var(--lg-border-blue)',
                              color: 'var(--lg-blue)'
                            }}
                          >
                            <span className="inline-flex items-center gap-1">
                              <Check size={11} weight="bold" aria-hidden="true" />
                              {installed.status === 'connected' ? '已连接' : '已安装'}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isInstalling}
                            onClick={() => startInstallMarketMcp(item)}
                            className="ea-focus lg-blue-btn shrink-0 h-7 px-2.5 rounded-lg font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <DownloadSimple size={12} weight="bold" aria-hidden="true" />
                            <span>
                              {isInstalling
                                ? '安装中...'
                                : item.configFields?.length
                                  ? '配置安装'
                                  : '安装'}
                            </span>
                          </button>
                        )}
                      </div>

                      <p className="leading-relaxed" style={{ color: 'var(--lg-text-secondary)' }}>
                        {item.description}
                      </p>

                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.5 rounded text-[11px]"
                            style={{
                              background: 'var(--lg-content-subtle)',
                              color: 'var(--lg-text-muted)'
                            }}
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Inline Quick Config Drawer for items requiring API keys or paths */}
                    {isConfiguring && item.configFields && (
                      <div
                        className="pt-2.5 mt-1 border-t space-y-2"
                        style={{ borderColor: 'var(--lg-border-hairline)' }}
                      >
                        {item.configFields.map((field) => (
                          <label key={field.key} className="block space-y-1">
                            <span className="font-medium text-[11px]" style={{ color: 'var(--lg-text-secondary)' }}>
                              {field.label}
                            </span>
                            <input
                              type={field.secret ? 'password' : 'text'}
                              value={configDraft[field.key] ?? ''}
                              onChange={(e) =>
                                setConfigDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                              }
                              placeholder={field.placeholder}
                              className="ea-focus w-full h-8 px-2.5 rounded-lg border bg-white text-xs"
                              style={{ borderColor: 'var(--lg-border-hairline)' }}
                            />
                          </label>
                        ))}
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setConfiguringMarketId(null)}
                            className="h-7 px-2.5 rounded-lg cursor-pointer hover:bg-zinc-100"
                            style={{ color: 'var(--lg-text-muted)' }}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={isInstalling}
                            onClick={() => void commitInstallMarketMcp(item)}
                            className="ea-focus lg-blue-btn h-7 px-3 rounded-lg font-medium cursor-pointer disabled:opacity-40"
                          >
                            {isInstalling ? '连接中...' : '确认安装并连接'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* INSTALLED SERVERS VIEW */}
      {viewMode === 'installed' && (
        <div className="space-y-4">
      {/* Quick Preset Templates */}
      <div className="flex flex-wrap items-center gap-2">
        <span style={{ color: 'var(--lg-text-muted)' }}>快速模板：</span>
        <button
          type="button"
          onClick={() =>
            openNewForm({
              name: 'Filesystem',
              transport: 'stdio',
              command: 'npx',
              args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
              description: '官方文件系统 MCP Server'
            })
          }
          className="ea-focus lg-interactive px-2.5 py-1 rounded-md border bg-white hover:bg-slate-50 cursor-pointer"
          style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
        >
          + Filesystem (Stdio)
        </button>
        <button
          type="button"
          onClick={() =>
            openNewForm({
              name: 'Memory',
              transport: 'stdio',
              command: 'npx',
              args: ['-y', '@modelcontextprotocol/server-memory'],
              description: '知识图谱记忆 MCP Server'
            })
          }
          className="ea-focus lg-interactive px-2.5 py-1 rounded-md border bg-white hover:bg-slate-50 cursor-pointer"
          style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
        >
          + Memory (Stdio)
        </button>
        <button
          type="button"
          onClick={() =>
            openNewForm({
              name: 'Remote MCP',
              transport: 'streamable-http',
              url: 'http://localhost:3001/mcp',
              description: '远程 Streamable HTTP MCP 端点'
            })
          }
          className="ea-focus lg-interactive px-2.5 py-1 rounded-md border bg-white hover:bg-slate-50 cursor-pointer"
          style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
        >
          + Remote HTTP
        </button>
      </div>

      {/* Add / Edit Form */}
      {formOpen && (
        <div
          className="lg-panel-enter rounded-xl border p-4 space-y-3"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-blue)'
          }}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
              {editingId ? '编辑 MCP 服务器' : '新增 MCP 服务器'}
            </span>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-xs cursor-pointer hover:underline"
              style={{ color: 'var(--lg-text-muted)' }}
            >
              取消
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span style={{ color: 'var(--lg-text-secondary)' }}>服务名称</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：GitHub / Postgres / Filesystem"
                className="ea-focus w-full h-8 px-2.5 rounded-lg border bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              />
            </label>

            <div className="space-y-1 block">
              <span className="block" style={{ color: 'var(--lg-text-secondary)' }}>传输协议</span>
              <CustomSelect
                value={transport}
                onChange={(v) => setTransport(v as McpTransportType)}
                className="w-full"
                options={[
                  { value: 'stdio', label: 'Stdio（本地命令行进程）' },
                  { value: 'streamable-http', label: 'Streamable HTTP（推荐远程）' },
                  { value: 'sse', label: 'SSE（Server-Sent Events）' }
                ]}
              />
            </div>
          </div>

          {transport === 'stdio' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1 block">
                  <span style={{ color: 'var(--lg-text-secondary)' }}>启动命令</span>
                  <input
                    type="text"
                    value={command}
                    onChange={(e) => setCommand(e.target.value)}
                    placeholder="npx / node / uvx / python"
                    className="ea-focus ea-mono w-full h-8 px-2.5 rounded-lg border bg-white"
                    style={{ borderColor: 'var(--lg-border-hairline)' }}
                  />
                </label>
                <label className="sm:col-span-2 space-y-1 block">
                  <span style={{ color: 'var(--lg-text-secondary)' }}>命令参数（JSON 数组或空格分隔）</span>
                  <input
                    type="text"
                    value={argsText}
                    onChange={(e) => setArgsText(e.target.value)}
                    placeholder="-y @modelcontextprotocol/server-memory"
                    className="ea-focus ea-mono w-full h-8 px-2.5 rounded-lg border bg-white"
                    style={{ borderColor: 'var(--lg-border-hairline)' }}
                  />
                </label>
              </div>
              <label className="space-y-1 block">
                <span style={{ color: 'var(--lg-text-secondary)' }}>环境变量（每行 KEY=VALUE，可选）</span>
                <textarea
                  rows={2}
                  value={envText}
                  onChange={(e) => setEnvText(e.target.value)}
                  placeholder="GITHUB_TOKEN=ghp_xxx"
                  className="ea-focus ea-mono w-full p-2 rounded-lg border bg-white resize-y"
                  style={{ borderColor: 'var(--lg-border-hairline)' }}
                />
              </label>
            </>
          ) : (
            <>
              <label className="space-y-1 block">
                <span style={{ color: 'var(--lg-text-secondary)' }}>服务端 URL</span>
                <input
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.com/mcp"
                  className="ea-focus ea-mono w-full h-8 px-2.5 rounded-lg border bg-white"
                  style={{ borderColor: 'var(--lg-border-hairline)' }}
                />
              </label>
              <label className="space-y-1 block">
                <span style={{ color: 'var(--lg-text-secondary)' }}>请求头 Headers（每行 Key: Value，可选）</span>
                <textarea
                  rows={2}
                  value={headersText}
                  onChange={(e) => setHeadersText(e.target.value)}
                  placeholder="Authorization: Bearer sk-..."
                  className="ea-focus ea-mono w-full p-2 rounded-lg border bg-white resize-y"
                  style={{ borderColor: 'var(--lg-border-hairline)' }}
                />
              </label>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <CustomCheckbox
              checked={autoConnect}
              onChange={setAutoConnect}
              label="应用启动时自动连接"
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving || !name.trim()}
                onClick={() => void handleSave(false)}
                className="ea-focus lg-interactive h-8 px-3 rounded-lg border bg-white font-medium cursor-pointer hover:bg-slate-50 disabled:opacity-40"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
              >
                仅保存
              </button>
              <button
                type="button"
                disabled={saving || !name.trim()}
                onClick={() => void handleSave(true)}
                className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg font-medium cursor-pointer disabled:opacity-40"
              >
                {saving ? '连接中...' : '保存并连接'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Server List */}
      {mcpServers.length === 0 ? (
        <div
          className="rounded-xl border p-8 text-center space-y-2"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)',
            color: 'var(--lg-text-muted)'
          }}
        >
          <Plug size={22} className="mx-auto opacity-60" aria-hidden="true" />
          <p>暂未配置 MCP 工具服务器</p>
          <p>点击上方「新增 MCP 服务」或选择快速模板即可接入外部工具生态。</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {mcpServers.map((item) => {
            const { config, status, error, tools } = item
            const isConnected = status === 'connected'
            const isConnecting = status === 'connecting'
            const toolsOpen = expandedToolsId === config.id

            return (
              <div
                key={config.id}
                className="rounded-xl border p-3.5 space-y-2.5 bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${isConnecting ? 'lg-pulse-dot' : ''}`}
                      style={{
                        background: isConnected
                          ? 'var(--lg-success)'
                          : isConnecting
                            ? 'var(--lg-blue)'
                            : status === 'error'
                              ? 'var(--lg-danger)'
                              : '#94A3B8'
                      }}
                    />
                    <span className="font-semibold truncate" style={{ color: 'var(--lg-text-primary)' }}>
                      {config.name}
                    </span>
                    <span
                      className="ea-mono px-1.5 py-0.5 rounded text-xs"
                      style={{
                        background: 'var(--lg-content-pill)',
                        color: 'var(--lg-text-secondary)'
                      }}
                    >
                      {config.transport}
                    </span>
                    {isConnected && (
                      <span
                        className="px-2 py-0.5 rounded text-xs font-medium inline-flex items-center gap-1"
                        style={{
                          background: 'var(--lg-success-soft)',
                          color: 'var(--lg-success)'
                        }}
                      >
                        <PlugsConnected size={11} aria-hidden="true" />
                        {tools.length} 工具
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isConnected ? (
                      <button
                        type="button"
                        onClick={() => void disconnectMcpServer(config.id)}
                        className="ea-focus lg-interactive h-7 px-2.5 rounded-md border bg-white font-medium cursor-pointer hover:bg-slate-50"
                        style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
                      >
                        断开
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isConnecting}
                        onClick={() => void connectMcpServer(config.id)}
                        className="ea-focus lg-blue-btn h-7 px-2.5 rounded-md font-medium cursor-pointer disabled:opacity-50"
                      >
                        {isConnecting ? '连接中...' : '连接'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditForm(config)}
                      className="ea-focus lg-interactive h-7 px-2.5 rounded-md border bg-white cursor-pointer hover:bg-slate-50"
                      style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
                    >
                      编辑
                    </button>

                    <button
                      type="button"
                      onClick={() => void deleteMcpServer(config.id)}
                      className="ea-focus lg-interactive w-7 h-7 rounded-md flex items-center justify-center cursor-pointer hover:bg-red-50"
                      style={{ color: 'var(--lg-danger)' }}
                      aria-label={`删除 ${config.name}`}
                    >
                      <Trash size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="ea-mono truncate" style={{ color: 'var(--lg-text-muted)' }}>
                  {config.transport === 'stdio'
                    ? `${config.command ?? ''} ${(config.args ?? []).join(' ')}`.trim()
                    : config.url}
                </div>

                {error && (
                  <div
                    className="rounded-lg border px-3 py-2"
                    style={{
                      background: 'var(--lg-danger-soft)',
                      borderColor: '#FECACA',
                      color: 'var(--lg-danger)'
                    }}
                  >
                    连接失败：{error}
                  </div>
                )}

                {tools.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setExpandedToolsId(toolsOpen ? null : config.id)}
                      className="ea-focus flex items-center gap-1 font-medium cursor-pointer"
                      style={{ color: 'var(--lg-blue)' }}
                    >
                      <CaretRight
                        size={12}
                        className={`transition-transform duration-200 ${toolsOpen ? 'rotate-90' : ''}`}
                        aria-hidden="true"
                      />
                      <Wrench size={12} aria-hidden="true" />
                      <span>查看已注册的 {tools.length} 个 MCP 工具</span>
                    </button>

                    <div className="lg-accordion" data-open={toolsOpen}>
                      <div className="lg-accordion-inner">
                        <div className="mt-2 space-y-1.5 pl-4">
                          {tools.map((tool) => (
                            <div
                              key={tool.qualifiedName}
                              className="rounded-lg border px-2.5 py-1.5"
                              style={{
                                background: 'var(--lg-content-subtle)',
                                borderColor: 'var(--lg-border-hairline)'
                              }}
                            >
                              <div className="ea-mono font-medium" style={{ color: 'var(--lg-text-primary)' }}>
                                {tool.qualifiedName}
                              </div>
                              {tool.description && (
                                <div className="mt-0.5" style={{ color: 'var(--lg-text-secondary)' }}>
                                  {tool.description}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
        </div>
      )}
    </div>
  )
}
