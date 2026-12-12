import { useShallow } from 'zustand/react/shallow'
import React, { lazy, startTransition, Suspense, useEffect, useRef, useState } from 'react'
import { CaretRight, Check, Plus, Trash } from '@phosphor-icons/react'
import type { GoogleRpcError } from '../../../shared/types/errors'
import type {
  ModelConfig,
  ProviderConfig,
  ProviderProtocol,
  ThinkingOverride
} from '../../../shared/types/provider'
import { useAppStore, type SettingsTab } from '../../stores/appStore'
import { GoogleErrorCard } from '../chat/GoogleErrorCard'
import { CustomSelect } from '../ui/CustomSelect'
import { AcpSettingsPanel } from './AcpSettingsPanel'

const McpSettingsPanel = lazy(() =>
  import('./McpSettingsPanel').then((m) => ({ default: m.McpSettingsPanel }))
)
const PromptEnhancerSettingsPanel = lazy(() =>
  import('./PromptEnhancerSettingsPanel').then((m) => ({ default: m.PromptEnhancerSettingsPanel }))
)
const MemorySettingsPanel = lazy(() =>
  import('./MemorySettingsPanel').then((m) => ({ default: m.MemorySettingsPanel }))
)
const SkillsSettingsPanel = lazy(() =>
  import('./SkillsSettingsPanel').then((m) => ({ default: m.SkillsSettingsPanel }))
)
const TerminalSettingsPanel = lazy(() =>
  import('./TerminalSettingsPanel').then((m) => ({ default: m.TerminalSettingsPanel }))
)
const UsageSettingsPanel = lazy(() =>
  import('./UsageSettingsPanel').then((m) => ({ default: m.UsageSettingsPanel }))
)

export const SettingsView: React.FC = () => {
  const { providers, settings, settingsTab, setSettingsOpen, setSettingsTab, refreshProviders, saveProvider, deleteProvider, updateSettings, saveSearchKey } = useAppStore(useShallow((state) => ({
    providers: state.providers,
    settings: state.settings,
    settingsTab: state.settingsTab,
    setSettingsOpen: state.setSettingsOpen,
    setSettingsTab: state.setSettingsTab,
    refreshProviders: state.refreshProviders,
    saveProvider: state.saveProvider,
    deleteProvider: state.deleteProvider,
    updateSettings: state.updateSettings,
    saveSearchKey: state.saveSearchKey
  })))

  const [visitedTabs, setVisitedTabs] = useState<Set<SettingsTab>>(() => new Set([settingsTab]))
  useEffect(() => {
    setVisitedTabs((prev) => (prev.has(settingsTab) ? prev : new Set(prev).add(settingsTab)))
  }, [settingsTab])

  const [selectedProviderId, setSelectedProviderId] = useState<string>('openai')
  const [name, setName] = useState('')
  const [protocol, setProtocol] = useState<ProviderProtocol>('openai-compatible')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [headersJson, setHeadersJson] = useState('{}')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [models, setModels] = useState<ModelConfig[]>([])
  const [newModelId, setNewModelId] = useState('')
  const [testResult, setTestResult] = useState<{
    ok: boolean
    message: string
    latencyMs: number
    googleError?: GoogleRpcError
  } | null>(null)
  const [testing, setTesting] = useState(false)
  const [fetchingModels, setFetchingModels] = useState(false)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [searchKeys, setSearchKeys] = useState<Record<string, string>>({})

  const activeProvider = providers.find((p) => p.id === selectedProviderId) ?? providers[0]
  const activeProviderIdRef = useRef<string | undefined>(activeProvider?.id)
  activeProviderIdRef.current = activeProvider?.id

  useEffect(() => {
    if (!activeProvider) return
    setName(activeProvider.name)
    setProtocol(activeProvider.protocol)
    setBaseUrl(activeProvider.baseUrl)
    setApiKeyInput('')
    setHeadersJson(JSON.stringify(activeProvider.customHeaders ?? {}, null, 2))
    setModels(activeProvider.models)
    setTestResult(null)
    setAdvancedOpen(false)
  }, [activeProvider?.id, providers.length])

  // Keep-Alive: App.tsx hides SettingsView with `hidden` instead of unmounting for instant switching.

  const persistProvider = async (nextModels?: ModelConfig[]): Promise<ProviderConfig | null> => {
    if (!activeProvider) return null
    let parsedHeaders: Record<string, string> = {}
    try {
      parsedHeaders = JSON.parse(headersJson || '{}') as Record<string, string>
    } catch {
      parsedHeaders = {}
    }
    const saved = await saveProvider({
      id: activeProvider.id,
      name: name.trim() || activeProvider.name,
      protocol,
      baseUrl: baseUrl.trim(),
      requiresApiKey: activeProvider.requiresApiKey,
      customHeaders: parsedHeaders,
      models: nextModels ?? models,
      enabled: activeProvider.enabled,
      isBuiltin: activeProvider.isBuiltin,
      apiKey: apiKeyInput.trim() || undefined
    })
    setApiKeyInput('')
    return saved
  }

  const handleSaveProvider = async (): Promise<void> => {
    if (!activeProvider) return
    const enteredNewKey = Boolean(apiKeyInput.trim())
    const saved = await persistProvider()
    if (!saved) return

    // Smart zero-config: automatically fetch models when saving a new key and model list is empty
    if ((enteredNewKey || !saved.requiresApiKey) && models.length === 0) {
      setFetchingModels(true)
      try {
        const fetched = await window.api.provider.fetchModels(saved.id)
        await refreshProviders()
        if (activeProviderIdRef.current === saved.id) {
          if (fetched.length > 0) {
            setModels(fetched)
            setSavedNotice(`已保存并自动获取 ${fetched.length} 个模型`)
          } else {
            setSavedNotice('已保存')
          }
        }
      } catch {
        if (activeProviderIdRef.current === saved.id) {
          setSavedNotice('已保存')
        }
      } finally {
        setFetchingModels(false)
      }
    } else {
      setSavedNotice('已保存')
    }
    setTimeout(() => setSavedNotice(null), 2600)
  }

  const handleAddCustomProvider = async (): Promise<void> => {
    const id = `custom_${Date.now().toString(36)}`
    const created: ProviderConfig = await saveProvider({
      id,
      name: '自定义 API',
      protocol: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      requiresApiKey: true,
      customHeaders: {},
      models: [],
      enabled: true,
      isBuiltin: false
    })
    setSelectedProviderId(created.id)
  }

  const handleTestConnection = async (): Promise<void> => {
    if (!activeProvider || testing) return
    const targetId = activeProvider.id
    setTesting(true)
    try {
      await persistProvider()
      const res = await window.api.provider.testConnection(targetId)
      if (activeProviderIdRef.current === targetId) {
        setTestResult(res)
      }
    } finally {
      setTesting(false)
    }
  }

  const handleFetchModels = async (): Promise<void> => {
    if (!activeProvider || fetchingModels) return
    const targetId = activeProvider.id
    setFetchingModels(true)
    try {
      await persistProvider()
      const list = await window.api.provider.fetchModels(targetId)
      if (activeProviderIdRef.current === targetId) {
        setModels(list)
      }
      await refreshProviders()
    } finally {
      setFetchingModels(false)
    }
  }

  const handleAddModel = (): void => {
    const id = newModelId.trim()
    if (!id) return
    const lower = id.toLowerCase()
    const autoThinking =
      /(^|\/)(o1|o3|o4|gpt-5)/.test(lower) ||
      lower.includes('reasoner') ||
      lower.includes('r1') ||
      lower.includes('thinking') ||
      lower.includes('qwq') ||
      lower.includes('qwen3') ||
      /claude[-_.]?(3[-_.]?7|4|sonnet[-_.]?4|opus[-_.]?4)/.test(lower) ||
      /gemini[-_.]?(2\.5|3|4)/.test(lower)
    setModels((prev) => [
      ...prev,
      {
        id,
        name: id,
        contextWindow: 128000,
        capabilities: {
          vision:
            lower.includes('vision') ||
            lower.includes('4o') ||
            lower.includes('gemini') ||
            lower.includes('claude'),
          thinking: autoThinking,
          thinkingAutoDetected: true,
          thinkingOverride: 'auto',
          tools: true,
          promptCache: protocol === 'anthropic'
        },
        enabled: true
      }
    ])
    setNewModelId('')
  }

  const cycleThinkingOverride = (modelId: string): void => {
    const order: ThinkingOverride[] = ['auto', 'force_on', 'force_off']
    setModels((prev) =>
      prev.map((m) => {
        if (m.id !== modelId) return m
        const cur = m.capabilities.thinkingOverride ?? 'auto'
        const next = order[(order.indexOf(cur) + 1) % order.length]
        return {
          ...m,
          capabilities: {
            ...m.capabilities,
            thinkingOverride: next
          }
        }
      })
    )
  }

  const navGroups: Array<{
    group: string
    items: Array<{ id: SettingsTab; label: string }>
  }> = [
    {
      group: '对话引擎',
      items: [
        { id: 'acp', label: 'ACP 引擎' },
        { id: 'providers', label: '自定义模型 API' },
        { id: 'prompt-enhancer', label: '提示词优化' }
      ]
    },
    {
      group: '能力与工具',
      items: [
        { id: 'mcp', label: '扩展工具 (MCP)' },
        { id: 'skills', label: '技能' },
        { id: 'memory', label: '记忆' },
        { id: 'search', label: '联网搜索' }
      ]
    },
    {
      group: '安全与系统',
      items: [
        { id: 'permissions', label: '安全与权限' },
        { id: 'terminal', label: '终端' },
        { id: 'usage', label: '用量统计' },
        { id: 'general', label: '偏好设置' }
      ]
    }
  ]

  return (
    <section className="preferences-page" aria-labelledby="preferences-title">
      {/* Left Calm Monochrome Navigation */}
      <div
        className="preferences-index ea-scroll"
      >
        <div
          className="preferences-heading"
        >
          <h1 id="preferences-title">设置</h1>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="surface-text"
          >
            返回
          </button>
        </div>

        {navGroups.map((grp) => (
          <div key={grp.group} className="space-y-0.5">
            <div
              className="px-3 pb-1 text-[11px] font-medium tracking-wide"
              style={{ color: 'var(--lg-text-muted)' }}
            >
              {grp.group}
            </div>
            {grp.items.map((item) => {
              const active = settingsTab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => startTransition(() => setSettingsTab(item.id))}
                  className="preferences-link"
                  aria-current={active ? 'page' : undefined}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ background: active ? 'var(--lg-blue)' : 'transparent' }}
                    />
                    <span>{item.label}</span>
                  </span>
                </button>
              )
            })}
          </div>
        ))}
      </div>

      {/* Right Content Container with Keep-Alive visited panels for 0ms tab switches */}
      <div className="preferences-content ea-scroll">
        <div className="preferences-sheet">
          <Suspense
            fallback={
              <div className="py-12 text-center text-xs" style={{ color: 'var(--lg-text-muted)' }}>
                加载设置面板...
              </div>
            }
          >
            {visitedTabs.has('acp') && (
              <div hidden={settingsTab !== 'acp'}>
                <AcpSettingsPanel />
              </div>
            )}
            {visitedTabs.has('prompt-enhancer') && (
              <div hidden={settingsTab !== 'prompt-enhancer'}>
                <PromptEnhancerSettingsPanel
                  onConfigureDeepSeek={() => {
                    setSelectedProviderId('deepseek')
                    startTransition(() => setSettingsTab('providers'))
                  }}
                />
              </div>
            )}
            {visitedTabs.has('memory') && (
              <div hidden={settingsTab !== 'memory'}>
                <MemorySettingsPanel />
              </div>
            )}
            {visitedTabs.has('skills') && (
              <div hidden={settingsTab !== 'skills'}>
                <SkillsSettingsPanel />
              </div>
            )}
            {visitedTabs.has('terminal') && (
              <div hidden={settingsTab !== 'terminal'}>
                <TerminalSettingsPanel />
              </div>
            )}
            {visitedTabs.has('mcp') && (
              <div hidden={settingsTab !== 'mcp'}>
                <McpSettingsPanel />
              </div>
            )}
            {visitedTabs.has('usage') && (
              <div hidden={settingsTab !== 'usage'}>
                <UsageSettingsPanel />
              </div>
            )}
          </Suspense>
          {settingsTab === 'providers' && activeProvider && (
            <div className="max-w-4xl grid grid-cols-1 md:grid-cols-12 gap-5">
              <div className="md:col-span-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold" style={{ color: 'var(--lg-text-secondary)' }}>
                    服务商 ({providers.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleAddCustomProvider()}
                    className="ea-focus lg-blue-btn h-7 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={12} aria-hidden="true" />
                    <span>新增</span>
                  </button>
                </div>

                <div className="lg-stagger space-y-1.5">
                  {providers.map((p) => {
                    const selected = p.id === activeProvider.id
                    const ready = !p.requiresApiKey || p.hasApiKey
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedProviderId(p.id)}
                        className="ea-focus lg-interactive lg-card-hover w-full px-3 py-2.5 rounded-xl border flex items-center justify-between text-left cursor-pointer"
                        style={{
                          background: selected ? '#FFFFFF' : 'var(--lg-content-subtle)',
                          borderColor: selected ? '#111111' : 'var(--lg-border-hairline)'
                        }}
                      >
                        <div className="min-w-0">
                          <div
                            className="text-xs font-semibold truncate"
                            style={{ color: '#111111' }}
                          >
                            {p.name}
                          </div>
                          <div className="text-xs truncate mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                            {p.models.length > 0
                              ? `${p.models.length} 个模型`
                              : !p.requiresApiKey
                                ? '本地免密钥'
                                : p.hasApiKey
                                  ? '已填密钥'
                                  : '未配置'}
                          </div>
                        </div>
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ background: ready ? 'var(--lg-blue)' : '#D4D4D8' }}
                          title={ready ? '密钥已配置' : '未填写密钥'}
                        />
                      </button>
                    )
                  })}
                </div>
              </div>

              <div
                key={activeProvider.id}
                className="lg-panel-enter md:col-span-8 rounded-xl border p-5 space-y-4 text-xs bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-b pb-3.5"
                  style={{ borderColor: 'var(--lg-border-hairline)' }}
                >
                  <div>
                    <h2 className="text-sm font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                      {activeProvider.name}
                    </h2>
                    <p className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                      填入 API 密钥并保存后，将自动为你获取可用模型
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!activeProvider.isBuiltin && (
                      <button
                        type="button"
                        onClick={() => void deleteProvider(activeProvider.id)}
                        className="ea-focus lg-interactive h-8 px-2.5 rounded-lg border cursor-pointer bg-white hover:bg-red-50"
                        style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-danger)' }}
                        aria-label="删除自定义服务商"
                      >
                        <Trash size={13} aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={testing}
                      onClick={() => void handleTestConnection()}
                      className={`ea-focus lg-interactive h-8 px-3 rounded-lg border font-medium cursor-pointer bg-white hover:bg-zinc-50 ${
                        testing ? 'lg-shimmer-bar opacity-80' : ''
                      }`}
                      style={{
                        borderColor: 'var(--lg-border-hairline)',
                        color: 'var(--lg-text-primary)'
                      }}
                    >
                      {testing ? '测试中...' : '测试连接'}
                    </button>
                    <button
                      type="button"
                      disabled={fetchingModels}
                      onClick={() => void handleSaveProvider()}
                      className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg font-medium cursor-pointer flex items-center gap-1"
                    >
                      {savedNotice ? (
                        <>
                          <Check size={12} weight="bold" aria-hidden="true" />
                          <span>{savedNotice}</span>
                        </>
                      ) : fetchingModels ? (
                        <span>获取模型中...</span>
                      ) : (
                        <span>保存</span>
                      )}
                    </button>
                  </div>
                </div>

                {testResult &&
                  (testResult.ok ? (
                    <div
                      className="lg-toast-enter px-3 py-2 rounded-lg flex items-center justify-between"
                      style={{
                        background: 'var(--lg-blue-soft)',
                        color: 'var(--lg-blue)'
                      }}
                    >
                      <span>{testResult.message}</span>
                      <span className="ea-mono font-semibold">{testResult.latencyMs}ms</span>
                    </div>
                  ) : testResult.googleError ? (
                    <GoogleErrorCard error={testResult.googleError} compact />
                  ) : (
                    <div
                      className="lg-toast-enter px-3 py-2 rounded-lg flex items-center justify-between"
                      style={{
                        background: 'var(--lg-danger-soft)',
                        color: 'var(--lg-danger)'
                      }}
                    >
                      <span>{testResult.message}</span>
                      <span className="ea-mono font-semibold">{testResult.latencyMs}ms</span>
                    </div>
                  ))}

                {/* API Key First (Most Important for Beginners) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
                      API 密钥
                    </label>
                    <span
                      className="text-xs"
                      style={{
                        color: activeProvider.hasApiKey ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                      }}
                    >
                      {activeProvider.hasApiKey
                        ? '已安全加密保存'
                        : activeProvider.requiresApiKey
                          ? '尚未填写'
                          : '本地服务可留空'}
                    </span>
                  </div>
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={activeProvider.hasApiKey ? '••••••••••••••••（输入新密钥以替换）' : '粘贴你的 API Key...'}
                    className="ea-focus ea-mono w-full h-9 px-3 rounded-lg border bg-white"
                    style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                  />
                </div>

                <div>
                  <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                    接口地址 (Base URL)
                  </label>
                  <input
                    type="text"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    className="ea-focus ea-mono w-full h-9 px-3 rounded-lg border bg-white"
                    style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                      名称
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="ea-focus w-full h-9 px-3 rounded-lg border bg-white"
                      style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                      接口格式
                    </label>
                    <CustomSelect
                      value={protocol}
                      onChange={(v) => setProtocol(v as ProviderProtocol)}
                      className="w-full h-9"
                      options={[
                        { value: 'openai-compatible', label: 'OpenAI 兼容格式' },
                        { value: 'anthropic', label: 'Claude 原生格式' },
                        { value: 'gemini', label: 'Gemini 原生格式' }
                      ]}
                    />
                  </div>
                </div>

                {/* Models Section */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
                      可用模型 ({models.length})
                    </span>
                    <button
                      type="button"
                      disabled={fetchingModels}
                      onClick={() => void handleFetchModels()}
                      className="lg-interactive cursor-pointer hover:underline font-medium"
                      style={{ color: 'var(--lg-blue)' }}
                    >
                      {fetchingModels ? '获取中...' : '自动获取模型列表'}
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newModelId}
                      onChange={(e) => setNewModelId(e.target.value)}
                      placeholder="也可手动输入模型名称，如 deepseek-chat"
                      className="ea-focus ea-mono flex-1 h-8 px-3 rounded-lg border bg-white"
                      style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                    />
                    <button
                      type="button"
                      onClick={handleAddModel}
                      className="ea-focus lg-interactive h-8 px-3 rounded-lg border font-medium cursor-pointer bg-white hover:bg-zinc-50"
                      style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                    >
                      添加
                    </button>
                  </div>

                  <div className="max-h-48 overflow-y-auto ea-scroll space-y-1">
                    {models.length === 0 ? (
                      <div
                        className="px-3 py-4 rounded-xl border text-center"
                        style={{
                          background: 'var(--lg-content-subtle)',
                          borderColor: 'var(--lg-border-hairline)',
                          color: 'var(--lg-text-muted)'
                        }}
                      >
                        填写密钥并点击「保存」后会自动拉取可用模型
                      </div>
                    ) : (
                      models.map((m) => {
                        const ov = m.capabilities.thinkingOverride ?? 'auto'
                        const effThinking =
                          ov === 'force_on'
                            ? true
                            : ov === 'force_off'
                              ? false
                              : Boolean(m.capabilities.thinking)
                        const ovLabel =
                          ov === 'force_on'
                            ? '深度思考：开启'
                            : ov === 'force_off'
                              ? '深度思考：关闭'
                              : effThinking
                                ? '深度思考：自动'
                                : '常规模式'

                        return (
                          <div
                            key={m.id}
                            className="lg-chip-enter px-3 py-1.5 rounded-lg border flex items-center justify-between gap-2 bg-white"
                            style={{ borderColor: 'var(--lg-border-hairline)' }}
                          >
                            <span className="ea-mono truncate flex-1">{m.id}</span>
                            <button
                              type="button"
                              onClick={() => cycleThinkingOverride(m.id)}
                              className="ea-focus px-2 py-0.5 rounded-md border text-xs cursor-pointer shrink-0"
                              style={{
                                background: effThinking ? 'var(--lg-blue-soft)' : 'var(--lg-content-subtle)',
                                borderColor: effThinking ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)',
                                color: effThinking ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                              }}
                              title="点击切换深度思考识别方式（切换后点保存生效）"
                            >
                              {ovLabel}
                            </button>
                            <button
                              type="button"
                              onClick={() => setModels((prev) => prev.filter((x) => x.id !== m.id))}
                              className="lg-interactive cursor-pointer hover:opacity-75 px-1"
                              style={{ color: 'var(--lg-text-muted)' }}
                              aria-label={`移除模型 ${m.id}`}
                            >
                              ×
                            </button>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>

                {/* Collapsible Advanced Headers */}
                <div
                  className="rounded-lg border overflow-hidden"
                  style={{ borderColor: 'var(--lg-border-hairline)' }}
                >
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen(!advancedOpen)}
                    aria-expanded={advancedOpen}
                    className="ea-focus w-full px-3 py-2 flex items-center justify-between text-xs font-medium cursor-pointer hover:bg-zinc-50"
                    style={{ color: 'var(--lg-text-muted)' }}
                  >
                    <span>高级选项（自定义请求头）</span>
                    <CaretRight
                      size={12}
                      className={`transition-transform duration-200 ${advancedOpen ? 'rotate-90' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                  <div className="lg-accordion" data-open={advancedOpen}>
                    <div className="lg-accordion-inner">
                      <div className="p-3 pt-1">
                        <textarea
                          rows={2}
                          value={headersJson}
                          onChange={(e) => setHeadersJson(e.target.value)}
                          placeholder='{"X-Custom-Header": "value"}'
                          className="ea-focus ea-mono w-full p-2 rounded-lg border resize-none bg-white"
                          style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {settingsTab === 'search' && settings && (
            <div className="max-w-2xl space-y-4 text-xs">
              <div>
                <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                  联网搜索
                </h2>
                <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
                  当需要最新资料时，助手会按顺序自动选用已启用的搜索来源。
                </p>
              </div>
              <div
                className="rounded-xl border divide-y bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                {settings.searchEngines.map((eng) => (
                  <div
                    key={eng.id}
                    className="p-3.5 flex flex-wrap items-center justify-between gap-3"
                    style={{ borderColor: 'var(--lg-border-hairline)' }}
                  >
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                        {eng.name}
                      </div>
                      <div style={{ color: 'var(--lg-text-muted)' }}>{eng.description}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      {eng.requiresApiKey && (
                        <>
                          <input
                            type="password"
                            value={searchKeys[eng.id] ?? ''}
                            onChange={(e) =>
                              setSearchKeys((prev) => ({ ...prev, [eng.id]: e.target.value }))
                            }
                            placeholder={eng.hasApiKey ? '已安全保存' : '输入密钥'}
                            className="ea-mono w-36 h-8 px-2.5 rounded-lg border bg-white"
                            style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                          />
                          <button
                            type="button"
                            disabled={!(searchKeys[eng.id] ?? '').trim()}
                            onClick={() => {
                              const val = (searchKeys[eng.id] ?? '').trim()
                              if (!val) return
                              void saveSearchKey(eng.id, val)
                              setSearchKeys((prev) => ({ ...prev, [eng.id]: '' }))
                            }}
                            className="lg-blue-btn h-8 px-3 rounded-lg font-medium cursor-pointer disabled:opacity-40"
                          >
                            保存
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const updated = settings.searchEngines.map((x) =>
                            x.id === eng.id ? { ...x, enabled: !x.enabled } : x
                          )
                          void updateSettings({ searchEngines: updated })
                        }}
                        className="lg-interactive h-8 px-3 rounded-lg border cursor-pointer font-medium"
                        style={{
                          background: eng.enabled ? 'var(--lg-blue-soft)' : '#FFFFFF',
                          borderColor: eng.enabled ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)',
                          color: eng.enabled ? 'var(--lg-blue)' : 'var(--lg-text-secondary)'
                        }}
                      >
                        {eng.enabled ? '已开启' : '未开启'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {settingsTab === 'permissions' && settings && (
            <div className="max-w-2xl space-y-4 text-xs">
              <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                安全与权限
              </h2>
              <div
                className="rounded-xl border p-4 space-y-4 bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-medium" style={{ color: 'var(--lg-text-primary)' }}>
                      默认执行方式
                    </div>
                    <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                      控制助手修改文件或运行命令前是否需要你确认
                    </div>
                  </div>
                  <CustomSelect
                    value={settings.defaultPermissionMode}
                    onChange={(v) =>
                      void updateSettings({
                        defaultPermissionMode: v as 'ask' | 'standard' | 'auto'
                      })
                    }
                    className="min-w-[168px]"
                    options={[
                      { value: 'standard', label: '操作前询问（推荐）' },
                      { value: 'ask', label: '每次操作都确认' },
                      { value: 'auto', label: '自动执行' }
                    ]}
                  />
                </div>

                <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--lg-border-hairline)' }}>
                  <div className="font-medium" style={{ color: 'var(--lg-text-primary)' }}>
                    已信任的常用操作
                  </div>
                  <div className="flex flex-wrap gap-1.5 ea-mono">
                    {settings.commandWhitelist.map((prefix) => (
                      <span
                        key={prefix}
                        className="lg-chip-enter inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border"
                        style={{
                          background: 'var(--lg-content-subtle)',
                          borderColor: 'var(--lg-border-hairline)'
                        }}
                      >
                        {prefix}
                        <button
                          type="button"
                          onClick={() =>
                            void updateSettings({
                              commandWhitelist: settings.commandWhitelist.filter((p) => p !== prefix)
                            })
                          }
                          className="lg-interactive cursor-pointer hover:opacity-75"
                          aria-label={`移除 ${prefix}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {settingsTab === 'general' && settings && (
            <div className="max-w-2xl space-y-4 text-xs">
              <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                偏好设置
              </h2>
              <div
                className="rounded-xl border p-4 space-y-4 bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium">显示语言</span>
                  <CustomSelect
                    value={settings.language}
                    onChange={(v) => void updateSettings({ language: v as 'zh' | 'en' })}
                    className="min-w-[132px]"
                    options={[
                      { value: 'zh', label: '简体中文' },
                      { value: 'en', label: 'English' }
                    ]}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-medium">关闭窗口时保留在右下角托盘</span>
                  <button
                    type="button"
                    onClick={() => void updateSettings({ minimizeToTray: !settings.minimizeToTray })}
                    className="lg-interactive h-8 px-3 rounded-lg border cursor-pointer font-medium"
                    style={{
                      background: settings.minimizeToTray ? 'var(--lg-blue-soft)' : '#FFFFFF',
                      borderColor: settings.minimizeToTray
                        ? 'var(--lg-border-blue)'
                        : 'var(--lg-border-hairline)',
                      color: settings.minimizeToTray ? 'var(--lg-blue)' : 'var(--lg-text-secondary)'
                    }}
                  >
                    {settings.minimizeToTray ? '已开启' : '已关闭'}
                  </button>
                </div>

                <div
                  className="pt-3 border-t flex items-center justify-between"
                  style={{ borderColor: 'var(--lg-border-hairline)' }}
                >
                  <div>
                    <span className="font-medium">终端、超时与环境变量</span>
                    <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                      当前默认运行环境：{settings.defaultShell}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettingsTab('terminal')}
                    className="ea-focus lg-interactive h-8 px-3 rounded-lg border cursor-pointer font-medium bg-white hover:bg-zinc-50"
                    style={{
                      borderColor: 'var(--lg-border-hairline)',
                      color: 'var(--lg-blue)'
                    }}
                  >
                    前往终端设置
                  </button>
                </div>
              </div>

              <div
                className="rounded-xl border p-4 space-y-4"
                style={{
                  background: 'var(--lg-content-surface)',
                  borderColor: 'var(--lg-border-hairline)'
                }}
              >
                <div>
                  <div className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                    上下文稳定与长任务保护
                  </div>
                  <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                    自动折叠历史长输出、接近上下文上限时无感压缩，并防止多步任务中断
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-medium">自动精简长对话上下文</div>
                    <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                      在接近模型上下文上限前自动生成结构化交接摘要
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const cur = settings.agentLoop ?? {
                        autoCompactEnabled: true,
                        autoCompactThreshold: 0.78,
                        maxSteps: 35
                      }
                      void updateSettings({
                        agentLoop: { ...cur, autoCompactEnabled: !cur.autoCompactEnabled }
                      })
                    }}
                    className="lg-interactive h-8 px-3 rounded-lg border cursor-pointer font-medium"
                    style={{
                      background:
                        (settings.agentLoop?.autoCompactEnabled ?? true)
                          ? 'var(--lg-blue-soft)'
                          : '#FFFFFF',
                      borderColor:
                        (settings.agentLoop?.autoCompactEnabled ?? true)
                          ? 'var(--lg-border-blue)'
                          : 'var(--lg-border-hairline)',
                      color:
                        (settings.agentLoop?.autoCompactEnabled ?? true)
                          ? 'var(--lg-blue)'
                          : 'var(--lg-text-secondary)'
                    }}
                  >
                    {(settings.agentLoop?.autoCompactEnabled ?? true) ? '已开启' : '已关闭'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-medium">自动精简触发水位</div>
                    <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                      上下文占用超过该比例时自动整理历史
                    </div>
                  </div>
                  <CustomSelect
                    value={String(settings.agentLoop?.autoCompactThreshold ?? 0.78)}
                    onChange={(v) => {
                      const cur = settings.agentLoop ?? {
                        autoCompactEnabled: true,
                        autoCompactThreshold: 0.78,
                        maxSteps: 35
                      }
                      void updateSettings({
                        agentLoop: { ...cur, autoCompactThreshold: Number(v) }
                      })
                    }}
                    className="min-w-[180px]"
                    options={[
                      { value: '0.7', label: '70%（更激进保清晰）' },
                      { value: '0.78', label: '78%（推荐均衡）' },
                      { value: '0.85', label: '85%（保留更多原历史）' }
                    ]}
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-medium">单轮最大连续执行步数</div>
                    <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                      到达上限后会保留断点并支持一键继续执行
                    </div>
                  </div>
                  <CustomSelect
                    value={String(settings.agentLoop?.maxSteps ?? 35)}
                    onChange={(v) => {
                      const cur = settings.agentLoop ?? {
                        autoCompactEnabled: true,
                        autoCompactThreshold: 0.78,
                        maxSteps: 35
                      }
                      void updateSettings({
                        agentLoop: { ...cur, maxSteps: Number(v) }
                      })
                    }}
                    className="min-w-[164px]"
                    options={[
                      { value: '20', label: '20 步（轻快）' },
                      { value: '35', label: '35 步（推荐）' },
                      { value: '50', label: '50 步（深度长任务）' }
                    ]}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
