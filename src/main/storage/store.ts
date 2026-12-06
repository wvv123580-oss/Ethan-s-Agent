import { MessageRepository, type SqliteConnection } from './message-repository'
import type { RunRecord, RunPhase, SessionInspection } from '../../shared/types/execution'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { SessionEngineType, ThinkingLevel } from '../../shared/types/acp'
import type {
  AgentStatus,
  FileChangeRecord,
  PermissionMode,
  TaskPlanItem
} from '../../shared/types/agent'
import {
  DEFAULT_AGENT_PRESETS,
  type AgentPreset,
  type AgentPresetInput
} from '../../shared/types/agent-preset'
import type { McpServerConfig } from '../../shared/types/mcp'
import type { MemoryInput, MemoryItem, MemoryScope } from '../../shared/types/memory'
import type {
  NormalizedMessage,
  ProviderConfig,
  ProviderInput
} from '../../shared/types/provider'
import type {
  ScheduledTask,
  ScheduledTaskInput,
  ScheduledTaskStatus
} from '../../shared/types/schedule'
import type {
  DailyUsagePoint,
  ModelUsageSummary,
  SessionUsageSummary,
  UsageAnalytics,
  UsageRecord
} from '../../shared/types/usage'
import type {
  AppSettings,
  FileSnapshot,
  SessionDetail,
  SessionSearchHit,
  SessionSummary,
  Workspace
} from '../../shared/types/workspace'
import { createGoogleRpcError } from '../errors/google-error'
import type { ContextCheckpoint } from '../agent/compactor'
import type { SecretVault } from './secret-vault'

interface PersistedData {
  workspaces: Workspace[]
  sessions: SessionSummary[]
  messages: Record<string, NormalizedMessage[]>
  snapshots: FileSnapshot[]
  providers: Omit<ProviderConfig, 'hasApiKey'>[]
  settings: AppSettings
  disabledSkillIds: string[]
  mcpServers?: McpServerConfig[]
  memories?: MemoryItem[]
  agentPresets?: AgentPreset[]
  usageRecords?: UsageRecord[]
  scheduledTasks?: ScheduledTask[]
  taskPlans?: Record<string, TaskPlanItem[]>
  contextCheckpoints?: Record<string, ContextCheckpoint>
  runs?: RunRecord[]
  contextRequests?: Record<string, NonNullable<SessionInspection['context']['lastRequest']>>
  presetsClearedV2?: boolean
}

const DEFAULT_SETTINGS: AppSettings = {
  reducedTransparency: false,
  language: 'zh',
  defaultShell: process.platform === 'win32' ? 'powershell' : 'bash',
  minimizeToTray: true,
  memoryEnabled: true,
  defaultPermissionMode: 'standard',
  commandWhitelist: ['git status', 'pnpm typecheck'],
  searchEngines: [
    {
      id: 'tavily',
      name: 'Tavily Search API',
      enabled: true,
      priority: 1,
      requiresApiKey: true,
      hasApiKey: false,
      description: 'AI 优化检索摘要与技术文档检索'
    },
    {
      id: 'bocha',
      name: '博查 Bocha Search',
      enabled: false,
      priority: 2,
      requiresApiKey: true,
      hasApiKey: false,
      description: '中文实时网页与百科搜索增强'
    },
    {
      id: 'brave',
      name: 'Brave Search API',
      enabled: false,
      priority: 3,
      requiresApiKey: true,
      hasApiKey: false,
      description: '隐私优先独立索引搜索引擎'
    },
    {
      id: 'exa',
      name: 'Exa Neural Search',
      enabled: false,
      priority: 4,
      requiresApiKey: true,
      hasApiKey: false,
      description: '语义向量检索，适合论文与开发文档'
    },
    {
      id: 'searxng',
      name: 'SearXNG 自建实例',
      enabled: false,
      priority: 5,
      requiresApiKey: false,
      hasApiKey: false,
      baseUrl: 'http://localhost:8080',
      description: '免 Key 聚合元搜索引擎（需填写实例 URL）'
    },
    {
      id: 'duckduckgo',
      name: 'DuckDuckGo Lite（免 Key 兜底）',
      enabled: true,
      priority: 6,
      requiresApiKey: false,
      hasApiKey: false,
      description: '零配置兜底搜索引擎'
    }
  ],
  acp: {
    command: 'agy',
    args: ['acp'],
    forwardMcpServers: true
  },
  codexAcp: {
    command: 'codex-acp',
    args: [],
    forwardMcpServers: true
  },
  terminal: {
    defaultTimeoutSec: 60,
    customEnv: {},
    maxOutputChars: 32000
  },
  voice: {
    mode: 'api',
    language: 'auto',
    model: 'whisper-1',
    autoSend: false
  },
  agentLoop: {
    autoCompactEnabled: true,
    autoCompactThreshold: 0.78,
    maxSteps: 35
  }
}

// Zero hardcoded preset models: users fetch live models or enter custom model IDs.
const DEFAULT_PROVIDERS: Omit<ProviderConfig, 'hasApiKey'>[] = [
  {
    id: 'anthropic',
    name: 'Anthropic',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    requiresApiKey: true,
    customHeaders: {},
    enabled: true,
    isBuiltin: true,
    models: []
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    requiresApiKey: true,
    customHeaders: {},
    enabled: true,
    isBuiltin: true,
    models: []
  },
  {
    id: 'gemini',
    name: 'Google Gemini API',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    requiresApiKey: true,
    customHeaders: {},
    enabled: true,
    isBuiltin: true,
    models: []
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    requiresApiKey: true,
    customHeaders: {},
    enabled: true,
    isBuiltin: true,
    models: []
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresApiKey: true,
    customHeaders: {},
    enabled: true,
    isBuiltin: true,
    models: []
  },
  {
    id: 'ollama',
    name: 'Ollama (本地)',
    protocol: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:11434/v1',
    requiresApiKey: false,
    customHeaders: {},
    enabled: true,
    isBuiltin: true,
    models: []
  }
]

type SqliteDb = SqliteConnection

/**
 * AppStore provides persistent storage for workspaces, sessions, messages,
 * file snapshots, provider configs, and settings. Uses Node's built-in `node:sqlite`
 * when available and falls back cleanly to atomic JSON persistence without any C++ addons.
 */
export class AppStore {
  private dataDir: string
  private jsonPath: string
  private sqlitePath: string
  private db: SqliteDb | null = null
  private messageRepository: MessageRepository | null = null
  private closed = false
  private data: PersistedData
  private vault: SecretVault

  constructor(dataDir: string, vault: SecretVault) {
    this.dataDir = dataDir
    this.vault = vault
    this.jsonPath = path.join(dataDir, 'store.json')
    this.sqlitePath = path.join(dataDir, 'ethans-agent.sqlite')
    fs.mkdirSync(dataDir, { recursive: true })
    this.initSqliteIfAvailable()
    try {
      this.data = this.loadInitialData()
      this.seedDefaultsIfEmpty()
      if (this.db && !this.db.prepare('SELECT value FROM kv_store WHERE key=?').get('app_state_v2')) this.persist()
    } catch(error) { this.db?.close();this.db=null;throw error }
  }

  getStorageBackendInfo(): {
    backend: 'sqlite' | 'json'
    dataDir: string
    jsonPath: string
    sqlitePath: string
  } {
    return {
      backend: this.db ? 'sqlite' : 'json',
      dataDir: this.dataDir,
      jsonPath: this.jsonPath,
      sqlitePath: this.sqlitePath
    }
  }

  private initSqliteIfAvailable(): void {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const sqlite = require('node:sqlite') as { DatabaseSync?: new (p: string) => SqliteDb }
      if (sqlite?.DatabaseSync) {
        const db = new sqlite.DatabaseSync(this.sqlitePath)
        this.db = db
        db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
        db.exec(`
          CREATE TABLE IF NOT EXISTS kv_store (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at INTEGER NOT NULL
          );
        `)
        this.db = db
        const legacy = db.prepare('SELECT value FROM kv_store WHERE key=?').get('app_state')
        if (legacy && !db.prepare('SELECT value FROM kv_store WHERE key=?').get('app_state_v2') && !fs.existsSync(this.sqlitePath + '.pre-v2')) {
          db.prepare('VACUUM INTO ?').run(this.sqlitePath + '.pre-v2')
        }
        this.messageRepository = new MessageRepository(db)
      }
    } catch (error) {
      this.db?.close()
      this.db = null
      this.messageRepository = null
      if(fs.existsSync(this.sqlitePath)&&fs.statSync(this.sqlitePath).size>0)throw new Error(`无法安全打开数据库，原文件已保留：${this.sqlitePath}\n${String(error)}`)
    }
  }

  private loadInitialData(): PersistedData {
    if (this.db) {
      try {
        const normalized = this.db.prepare('SELECT value FROM kv_store WHERE key=?').get('app_state_v2')
        if (normalized) return { ...JSON.parse(String(normalized.value)), messages: this.messageRepository!.load() }
        const row = this.db.prepare('SELECT value FROM kv_store WHERE key = ?').get('app_state')
        if (row && typeof row.value === 'string') {
          return JSON.parse(row.value) as PersistedData
        }
      } catch (error) {
        if (this.db.prepare('SELECT value FROM kv_store WHERE key=?').get('app_state_v2')) throw error
        // Fallback to JSON file if sqlite row unreadable
      }
    }
    if (fs.existsSync(this.jsonPath)) {
      try {
        return JSON.parse(fs.readFileSync(this.jsonPath, 'utf8')) as PersistedData
      } catch (error) {
        throw new Error(`无法读取历史数据，原文件已保留：${this.jsonPath}\n${String(error)}`)
      }
    }
    return {
      workspaces: [],
      sessions: [],
      messages: {},
      snapshots: [],
      providers: structuredClone(DEFAULT_PROVIDERS),
      settings: structuredClone(DEFAULT_SETTINGS),
      disabledSkillIds: []
    }
  }

  private seedDefaultsIfEmpty(): void {
    let changed = false
    for (const run of this.data.runs ?? []) {
      if (run.phase === 'running' || run.phase === 'cancelling') {
        run.phase = 'interrupted'; run.updatedAt = Date.now()
        run.events.push({ phase: 'interrupted', at: run.updatedAt, detail: 'Application restarted' }); changed = true
      }
    }
    if (!this.data.providers || this.data.providers.length === 0) {
      this.data.providers = structuredClone(DEFAULT_PROVIDERS)
      this.data.presetsClearedV2 = true
      changed = true
    } else if (!this.data.presetsClearedV2) {
      // Remove legacy hardcoded preset models once on v2.0 upgrade
      const legacyIds = new Set([
        'claude-3-7-sonnet-20250219',
        'claude-3-5-haiku-20241022',
        'gpt-4o',
        'o3-mini',
        'gemini-2.5-pro-preview-03-25',
        'gemini-2.5-flash',
        'deepseek-chat',
        'deepseek-reasoner',
        'anthropic/claude-3.7-sonnet',
        'qwen2.5-coder:32b'
      ])
      for (const p of this.data.providers) {
        if (p.isBuiltin) {
          p.models = p.models.filter((m) => !legacyIds.has(m.id))
        }
      }
      this.data.presetsClearedV2 = true
      changed = true
    }

    if (!this.data.settings) {
      this.data.settings = structuredClone(DEFAULT_SETTINGS)
      changed = true
    } else {
      if (!this.data.settings.acp) {
        this.data.settings.acp = structuredClone(DEFAULT_SETTINGS.acp)
        changed = true
      }
      if (typeof this.data.settings.memoryEnabled !== 'boolean') {
        this.data.settings.memoryEnabled = true
        changed = true
      }
      if (!this.data.settings.terminal) {
        this.data.settings.terminal = structuredClone(DEFAULT_SETTINGS.terminal)
        changed = true
      }
      if (!this.data.settings.voice) {
        this.data.settings.voice = structuredClone(DEFAULT_SETTINGS.voice)
        changed = true
      }
    }
    if (!Array.isArray(this.data.memories)) {
      this.data.memories = []
      changed = true
    }
    if (!Array.isArray(this.data.agentPresets) || this.data.agentPresets.length === 0) {
      this.data.agentPresets = structuredClone(DEFAULT_AGENT_PRESETS)
      changed = true
    }
    if (!Array.isArray(this.data.usageRecords)) {
      this.data.usageRecords = []
      changed = true
    }
    if (!Array.isArray(this.data.scheduledTasks)) {
      this.data.scheduledTasks = []
      changed = true
    }

    // Backfill v2.0 fields on legacy sessions
    for (const s of this.data.sessions ?? []) {
      // No in-flight execution survives a process restart.
      if (!['idle', 'error', 'aborted'].includes(s.status)) {
        s.status = 'aborted'
        changed = true
      }
      const msgs = this.data.messages?.[s.id] ?? []
      if (!s.engineType) {
        s.engineType = 'third-party-api'
        changed = true
      }
      if (typeof s.engineLocked !== 'boolean') {
        s.engineLocked = msgs.length > 0
        changed = true
      }
      if (!s.thinkingLevel) {
        s.thinkingLevel = 'auto'
        changed = true
      }
    }

    if (!this.data.workspaces || this.data.workspaces.length === 0) {
      const now = Date.now()
      const generalWs: Workspace = {
        id: 'ws-general',
        name: '通用对话（无挂载目录）',
        rootPath: null,
        createdAt: now,
        lastOpenedAt: now
      }
      this.data.workspaces = [generalWs]
      const firstSession: SessionSummary = {
        id: crypto.randomUUID(),
        workspaceId: generalWs.id,
        title: '新对话',
        engineType: 'antigravity-acp',
        engineLocked: false,
        providerId: 'openai',
        modelId: '',
        thinkingLevel: 'auto',
        permissionMode: this.data.settings.defaultPermissionMode,
        status: 'idle',
        estimatedTokens: 0,
        createdAt: now,
        updatedAt: now
      }
      this.data.sessions = [firstSession]
      this.data.messages[firstSession.id] = []
      changed = true
    }
    if (changed) this.persist()
  }

  private persist(): void {
    if (this.closed) return
    if (this.messageRepository) {
      const { messages, ...metadata } = this.data
      this.messageRepository.save(metadata, messages)
      return
    }
    const serialized = JSON.stringify(this.data)
    const tmp = `${this.jsonPath}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(tmp, serialized, 'utf8')
    try {
      fs.renameSync(tmp, this.jsonPath)
    } catch {
      fs.copyFileSync(tmp, this.jsonPath)
      try {
        fs.unlinkSync(tmp)
      } catch {
        // Ignore temp cleanup failure
      }
    }
  }

  close(): void {
    this.closed = true
    this.db?.close()
    this.db = null
  }

  recordRun(sessionId: string, id: string, phase: RunPhase, detail?: string): void {
    if (!this.data.sessions.some(session => session.id === sessionId)) return
    this.data.runs ??= []
    let run = this.data.runs.find(item => item.id === id && item.sessionId === sessionId)
    if (!run) {
      run = { id, sessionId, phase, startedAt: Date.now(), updatedAt: Date.now(), events: [] }
      this.data.runs.push(run)
    }
    if (run.events.length && ['completed','failed','interrupted','paused'].includes(run.phase)) return
    run.phase = phase; run.updatedAt = Date.now()
    run.events.push({ phase, at: run.updatedAt, detail: detail?.slice(0,500) })
    this.data.runs = this.data.runs.slice(-1000)
    this.persist()
  }
  hasRun(sessionId: string, id: string): boolean {
    return Boolean(this.data.runs?.some(run => run.id === id && run.sessionId === sessionId))
  }
  recordContextRequest(sessionId: string, messageCount: number, systemTokens: number, checkpointMessages: number, messages?:NormalizedMessage[], ruleSources?:readonly string[]): void {
    if(!this.data.sessions.some(s=>s.id===sessionId))return
    this.data.contextRequests ??= {}
    this.data.contextRequests[sessionId] = { at: Date.now(), messageCount, systemTokens, checkpointMessages, ruleSources:ruleSources?[...ruleSources]:undefined,
      recentMessages:messages?.slice(-20).map(msg=>({id:msg.id,role:msg.role,preview:msg.blocks.map(b=>b.type==='text'?b.text:b.type==='tool_result'?b.output:`[${b.type}]`).join('\n').slice(0,240)})) }
    for(const [id] of Object.entries(this.data.contextRequests).filter(([id])=>id!==sessionId).sort((a,b)=>b[1].at-a[1].at).slice(99))delete this.data.contextRequests[id]
    this.persist()
  }
  inspectSession(sessionId: string): SessionInspection {
    const session = this.getSession(sessionId)
    if (!session) throw new Error('Session not found')
    const checkpoint = this.getContextCheckpoint(sessionId)
    return {
      runs: (this.data.runs ?? []).filter(run => run.sessionId === sessionId).slice(-15).reverse(),
      context: {
        engine: session.engineType, messageCount: session.messages.length, estimatedTokens: session.estimatedTokens,
        recoveryPending: Boolean(session.acpSessionNeedsHistory), remoteSessionAvailable: Boolean(session.acpSessionId),
        checkpointMessages: checkpoint?.coveredMessages ?? 0,
        storage: this.messageRepository ? 'sqlite-v2' : 'json',
        lastRequest: this.data.contextRequests?.[sessionId],
        checkpointSummary: checkpoint?.summaryMessage.blocks.filter(b=>b.type==='text').map(b=>b.type==='text'?b.text:'').join('\n') ?? ''
      }
    }
  }

  // --- Workspaces ---
  listWorkspaces(): Workspace[] {
    return [...this.data.workspaces].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
  }

  getWorkspace(id: string): Workspace | undefined {
    return this.data.workspaces.find((w) => w.id === id)
  }

  createWorkspace(name: string, rootPath: string | null): Workspace {
    if (rootPath) {
      const existing = this.data.workspaces.find(
        (w) => w.rootPath && path.resolve(w.rootPath).toLowerCase() === path.resolve(rootPath).toLowerCase()
      )
      if (existing) {
        existing.lastOpenedAt = Date.now()
        this.persist()
        return existing
      }
    }
    const now = Date.now()
    const ws: Workspace = {
      id: `ws-${crypto.randomUUID().slice(0, 8)}`,
      name,
      rootPath: rootPath ? path.resolve(rootPath) : null,
      createdAt: now,
      lastOpenedAt: now
    }
    this.data.workspaces.push(ws)
    this.persist()
    return ws
  }

  deleteWorkspace(id: string): void {
    if (id === 'ws-general') return
    this.data.workspaces = this.data.workspaces.filter((w) => w.id !== id)
    // Safely unbind any sessions referencing this workspace back to general chat (never destroy user chats)
    for (const s of this.data.sessions) {
      if (s.workspaceId === id) {
        s.workspaceId = 'ws-general'
        s.acpSessionId = undefined
        s.updatedAt = Date.now()
      }
    }
    this.persist()
  }

  // --- Sessions & Messages ---
  listSessions(workspaceId?: string): SessionSummary[] {
    const items = workspaceId
      ? this.data.sessions.filter((s) => s.workspaceId === workspaceId)
      : this.data.sessions
    return [...items].sort(
      (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt
    )
  }

  getSession(sessionId: string): SessionDetail | null {
    const summary = this.data.sessions.find((s) => s.id === sessionId)
    if (!summary) return null
    const messages = this.data.messages[sessionId] ?? []
    const changes: FileChangeRecord[] = this.data.snapshots
      .filter((sn) => sn.sessionId === sessionId)
      .map((sn) => ({
        snapshotId: sn.id,
        sessionId: sn.sessionId,
        turnId: sn.turnId,
        filePath: sn.filePath,
        relativePath: sn.relativePath,
        operation: sn.operation,
        diff: sn.diff,
        additions: sn.additions,
        deletions: sn.deletions,
        undone: sn.undone,
        createdAt: sn.createdAt
      }))
    const taskPlan = this.data.taskPlans?.[sessionId] ?? []
    return { ...summary, messages, changes, taskPlan }
  }

  getSessionTaskPlan(sessionId: string): TaskPlanItem[] {
    return this.data.taskPlans?.[sessionId] ?? []
  }

  setSessionTaskPlan(sessionId: string, items: TaskPlanItem[]): void {
    if (!this.data.taskPlans) {
      this.data.taskPlans = {}
    }
    this.data.taskPlans[sessionId] = items
    this.persist()
  }

  createSession(input: {
    workspaceId: string
    title?: string
    engineType?: SessionEngineType
    providerId?: string
    modelId?: string
    thinkingLevel?: ThinkingLevel
    permissionMode?: PermissionMode
    agentPresetId?: string
  }): SessionDetail {
    const now = Date.now()
    const engineType: SessionEngineType = input.engineType ?? 'antigravity-acp'
    const defaultProvider =
      this.listProviders().find((p) => p.enabled && p.models.length > 0 && (p.hasApiKey || !p.requiresApiKey)) ??
      this.listProviders().find((p) => p.enabled && p.hasApiKey) ??
      this.data.providers[0]
    const defaultModel = defaultProvider?.models.find((m) => m.enabled) ?? defaultProvider?.models[0]

    const session: SessionSummary = {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      title: input.title?.trim() || '新对话',
      pinned: false,
      agentPresetId: input.agentPresetId ?? 'agent-general',
      engineType,
      engineLocked: false,
      providerId: input.providerId ?? defaultProvider?.id ?? 'openai',
      modelId:
        input.modelId ?? (engineType === 'third-party-api' ? (defaultModel?.id ?? '') : ''),
      thinkingLevel: input.thinkingLevel ?? 'auto',
      permissionMode: input.permissionMode ?? this.data.settings.defaultPermissionMode,
      status: 'idle',
      estimatedTokens: 0,
      createdAt: now,
      updatedAt: now
    }
    this.data.sessions.push(session)
    this.data.messages[session.id] = []
    this.persist()
    return { ...session, messages: [], changes: [] }
  }

  setSessionEngine(sessionId: string, engineType: SessionEngineType): SessionSummary {
    const idx = this.data.sessions.findIndex((s) => s.id === sessionId)
    if (idx === -1) {
      throw createGoogleRpcError('NOT_FOUND', `Session not found: ${sessionId}`, 'system')
    }
    const existing = this.data.sessions[idx]
    const msgs = this.data.messages[sessionId] ?? []
    if (existing.engineLocked || msgs.length > 0) {
      throw createGoogleRpcError(
        'FAILED_PRECONDITION',
        '当前会话已开始对话，执行引擎分支已永久锁定，无法在 Google ACP 与第三方 API 之间切换。请新建对话以使用另一分支。',
        'system',
        { details: { sessionId, currentEngine: existing.engineType, requestedEngine: engineType } }
      )
    }

    const defaultProvider =
      this.listProviders().find((p) => p.enabled && p.models.length > 0) ?? this.data.providers[0]
    const defaultModel = defaultProvider?.models.find((m) => m.enabled) ?? defaultProvider?.models[0]

    const updated: SessionSummary = {
      ...existing,
      engineType,
      modelId: engineType === 'third-party-api' ? (defaultModel?.id ?? '') : '',
      providerId:
        engineType === 'third-party-api'
          ? (defaultProvider?.id ?? existing.providerId)
          : engineType,
      thinkingLevel: 'auto',
      updatedAt: Date.now()
    }
    this.data.sessions[idx] = updated
    this.persist()
    return updated
  }

  lockSessionEngine(sessionId: string): void {
    const s = this.data.sessions.find((x) => x.id === sessionId)
    if (s && !s.engineLocked) {
      s.engineLocked = true
      s.updatedAt = Date.now()
      this.persist()
    }
  }

  updateSession(
    sessionId: string,
    patch: Partial<
      Pick<
        SessionSummary,
        | 'workspaceId'
        | 'title'
        | 'titleLockedByUser'
        | 'pinned'
        | 'agentPresetId'
        | 'providerId'
        | 'modelId'
        | 'thinkingLevel'
        | 'acpSessionId'
        | 'acpSessionNeedsHistory'
        | 'permissionMode'
        | 'status'
        | 'estimatedTokens'
      >
    >
  ): SessionSummary {
    const idx = this.data.sessions.findIndex((s) => s.id === sessionId)
    if (idx === -1) throw new Error(`Session not found: ${sessionId}`)
    const prev = this.data.sessions[idx]
    const workspaceChanged =
      patch.workspaceId !== undefined && patch.workspaceId !== prev.workspaceId
    const presetChanged =
      patch.agentPresetId !== undefined && patch.agentPresetId !== prev.agentPresetId
    const updated: SessionSummary = {
      ...prev,
      ...patch,
      ...(workspaceChanged || presetChanged ? { acpSessionId: undefined, acpSessionNeedsHistory: undefined } : {}),
      updatedAt: Date.now()
    }
    this.data.sessions[idx] = updated
    this.persist()
    return updated
  }

  setSessionStatus(sessionId: string, status: AgentStatus): void {
    const s = this.data.sessions.find((x) => x.id === sessionId)
    if (s && s.status !== status) {
      s.status = status
      s.updatedAt = Date.now()
      // Transient runtime states (thinking/streaming/running_tool) stay in memory
      // to avoid blocking the main process with full-state disk writes mid-turn.
      if (['idle', 'error', 'aborted'].includes(status)) this.persist()
    }
  }

  deleteSession(sessionId: string): void {
    if (this.data.contextRequests) delete this.data.contextRequests[sessionId]
    if (this.data.runs) this.data.runs = this.data.runs.filter(run => run.sessionId !== sessionId)
    this.data.sessions = this.data.sessions.filter((s) => s.id !== sessionId)
    delete this.data.messages[sessionId]
    if (this.data.taskPlans) delete this.data.taskPlans[sessionId]
    if (this.data.contextCheckpoints) delete this.data.contextCheckpoints[sessionId]
    this.data.snapshots = this.data.snapshots.filter((sn) => sn.sessionId !== sessionId)
    this.persist()
  }

  appendMessage(message: NormalizedMessage): void {
    if (!this.data.sessions.some(session => session.id === message.sessionId)) return
    if (!this.data.messages[message.sessionId]) {
      this.data.messages[message.sessionId] = []
    }
    this.data.messages[message.sessionId].push(structuredClone(message))
    const session = this.data.sessions.find((s) => s.id === message.sessionId)
    if (session) {
      session.engineLocked = true
      session.updatedAt = Date.now()
      if (session.title === '新对话' && message.role === 'user') {
        const textBlock = message.blocks.find((b) => b.type === 'text')
        if (textBlock && textBlock.type === 'text') {
          const clean = textBlock.text.replace(/\s+/g, ' ').trim()
          if (clean) session.title = clean.slice(0, 36)
        }
      }
    }
    this.persist()
  }

  replaceMessages(sessionId: string, messages: NormalizedMessage[]): void {
    this.data.messages[sessionId] = [...messages]
    if (this.data.contextCheckpoints) delete this.data.contextCheckpoints[sessionId]
    this.persist()
  }

  getContextCheckpoint(sessionId: string): ContextCheckpoint | undefined {
    return this.data.contextCheckpoints?.[sessionId]
  }

  saveContextCheckpoint(sessionId: string, checkpoint: ContextCheckpoint): boolean {
    const messages = this.data.messages[sessionId]
    if (messages?.[checkpoint.coveredMessages - 1]?.id !== checkpoint.throughMessageId) return false
    this.data.contextCheckpoints ??= {}
    this.data.contextCheckpoints[sessionId] = checkpoint
    this.persist()
    return true
  }

  forkSession(sessionId: string, upToMessageId?: string): SessionDetail {
    const source = this.getSession(sessionId)
    if (!source) throw new Error(`Session not found: ${sessionId}`)

    let sourceMsgs = source.messages
    if (upToMessageId) {
      const idx = sourceMsgs.findIndex((m) => m.id === upToMessageId)
      if (idx >= 0) {
        sourceMsgs = sourceMsgs.slice(0, idx + 1)
      }
    }

    const now = Date.now()
    const newId = crypto.randomUUID()
    const baseTitle = source.title.replace(/\s*\(分支\)$/, '')
    const forked: SessionSummary = {
      id: newId,
      workspaceId: source.workspaceId,
      title: `${baseTitle} (分支)`,
      engineType: source.engineType,
      engineLocked: sourceMsgs.length > 0,
      providerId: source.providerId,
      modelId: source.modelId,
      thinkingLevel: source.thinkingLevel,
      permissionMode: source.permissionMode,
      status: 'idle',
      estimatedTokens: source.estimatedTokens,
      createdAt: now,
      updatedAt: now
    }

    const clonedMsgs: NormalizedMessage[] = sourceMsgs.map((m) => ({
      ...structuredClone(m),
      id: crypto.randomUUID(),
      sessionId: newId
    }))

    this.data.sessions.push(forked)
    this.data.messages[newId] = clonedMsgs
    this.persist()
    return { ...forked, messages: clonedMsgs, changes: [] }
  }

  searchSessionMessages(query: string, limit = 20): SessionSearchHit[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const cap = Math.max(1, Math.min(50, limit))
    const hits: SessionSearchHit[] = []
    if(this.messageRepository){
      for(const row of this.messageRepository.search(q,cap)){
        const msg=this.data.messages[row.sessionId]?.[row.position],session=this.data.sessions.find(s=>s.id===row.sessionId)
        if(!msg||!session||(msg.role!=='user'&&msg.role!=='assistant'))continue
        const text=msg.blocks.filter(b=>b.type==='text').map(b=>b.type==='text'?b.text:'').join(' ').replace(/\s+/g,' ').trim()
        const index=text.toLowerCase().indexOf(q)
        if(index<0)continue
        const start=Math.max(0,index-28),end=Math.min(text.length,index+q.length+52)
        hits.push({sessionId:session.id,sessionTitle:session.title,messageId:msg.id,role:msg.role,snippet:`${start>0?'…':''}${text.slice(start,end)}${end<text.length?'…':''}`,createdAt:msg.createdAt})
      }
      return hits
    }
    const sessionsByRecent = [...this.data.sessions].sort((a, b) => b.updatedAt - a.updatedAt)

    for (const sess of sessionsByRecent) {
      const msgs = this.data.messages[sess.id] ?? []
      for (let i = msgs.length - 1; i >= 0; i--) {
        const msg = msgs[i]
        if (msg.role !== 'user' && msg.role !== 'assistant') continue
        if (msg.blocks.every((b) => b.type === 'tool_result')) continue
        const rawText = msg.blocks
          .filter((b) => b.type === 'text')
          .map((b) => (b.type === 'text' ? b.text : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
        if (!rawText) continue
        const matchIdx = rawText.toLowerCase().indexOf(q)
        if (matchIdx < 0) continue
        const start = Math.max(0, matchIdx - 28)
        const end = Math.min(rawText.length, matchIdx + q.length + 52)
        const snippet = `${start > 0 ? '…' : ''}${rawText.slice(start, end)}${end < rawText.length ? '…' : ''}`
        hits.push({
          sessionId: sess.id,
          sessionTitle: sess.title,
          messageId: msg.id,
          role: msg.role,
          snippet,
          createdAt: msg.createdAt
        })
        if (hits.length >= cap) return hits
      }
    }
    return hits
  }

  truncateFromMessage(sessionId: string, messageId: string): boolean {
    const list = this.data.messages[sessionId]
    if (!list) return false
    const idx = list.findIndex((m) => m.id === messageId)
    if (idx === -1) return false
    this.data.messages[sessionId] = list.slice(0, idx)
    const checkpoint = this.getContextCheckpoint(sessionId)
    if (checkpoint && idx < checkpoint.coveredMessages && this.data.contextCheckpoints) {
      delete this.data.contextCheckpoints[sessionId]
    }
    const session = this.data.sessions.find((s) => s.id === sessionId)
    if (session) session.updatedAt = Date.now()
    this.persist()
    return true
  }

  exportSessionToMarkdown(sessionId: string): string {
    const detail = this.getSession(sessionId)
    if (!detail) throw new Error(`Session not found: ${sessionId}`)
    const ws = this.getWorkspace(detail.workspaceId)
    const lines: string[] = [
      `# ${detail.title}`,
      '',
      `- **模型**: \`${detail.modelId}\` (${detail.providerId})`,
      `- **工作区**: ${ws?.rootPath ? `\`${ws.rootPath}\`` : '通用对话模式'}`,
      `- **导出时间**: ${new Date().toISOString()}`,
      '',
      '---',
      ''
    ]

    for (const msg of detail.messages) {
      const onlyToolResults = msg.blocks.every((b) => b.type === 'tool_result')
      if (msg.role === 'user' && onlyToolResults) continue

      lines.push(msg.role === 'user' ? '## 用户' : `## 助手 (${msg.modelId ?? detail.modelId})`)
      lines.push('')
      for (const b of msg.blocks) {
        if (b.type === 'thinking' && b.thinking.trim()) {
          lines.push('<details><summary>深度思考过程</summary>\n')
          lines.push(b.thinking.trim())
          lines.push('\n</details>\n')
        } else if (b.type === 'text' && b.text.trim()) {
          lines.push(b.text.trim())
          lines.push('')
        } else if (b.type === 'tool_call') {
          lines.push(`> 调用工具 \`${b.name}\`: \`${JSON.stringify(b.input)}\``)
          lines.push('')
        } else if (b.type === 'image') {
          lines.push(`> [图片附件: ${b.name ?? 'image'}]`)
          lines.push('')
        }
      }
      lines.push('---', '')
    }

    return lines.join('\n')
  }

  // --- Snapshots ---
  saveSnapshot(snapshot: FileSnapshot): void {
    this.data.snapshots.push(snapshot)
    this.persist()
  }

  getSnapshot(snapshotId: string): FileSnapshot | undefined {
    return this.data.snapshots.find((s) => s.id === snapshotId)
  }

  listTurnSnapshots(sessionId: string, turnId: string): FileSnapshot[] {
    return this.data.snapshots
      .filter((s) => s.sessionId === sessionId && s.turnId === turnId && !s.undone)
      .sort((a, b) => b.createdAt - a.createdAt)
  }

  markSnapshotUndone(snapshotId: string): void {
    const snap = this.data.snapshots.find((s) => s.id === snapshotId)
    if (snap) {
      snap.undone = true
      this.persist()
    }
  }

  // --- Providers ---
  listProviders(): ProviderConfig[] {
    return this.data.providers.map((p) => ({
      ...p,
      hasApiKey: this.vault.hasSecret(`provider:${p.id}`)
    }))
  }

  getProvider(providerId: string): ProviderConfig | undefined {
    const p = this.data.providers.find((x) => x.id === providerId)
    if (!p) return undefined
    return {
      ...p,
      hasApiKey: this.vault.hasSecret(`provider:${p.id}`)
    }
  }

  saveProvider(input: ProviderInput): ProviderConfig {
    const { apiKey, ...rest } = input
    const idx = this.data.providers.findIndex((p) => p.id === input.id)
    if (idx === -1) {
      this.data.providers.push(rest)
    } else {
      this.data.providers[idx] = rest
    }
    if (typeof apiKey === 'string' && apiKey.trim().length > 0) {
      this.vault.setSecret(`provider:${input.id}`, apiKey.trim())
    }
    this.persist()
    return this.getProvider(input.id)!
  }

  deleteProvider(providerId: string): void {
    const target = this.data.providers.find((p) => p.id === providerId)
    if (!target || target.isBuiltin) return
    this.data.providers = this.data.providers.filter((p) => p.id !== providerId)
    this.vault.deleteSecret(`provider:${providerId}`)
    this.persist()
  }

  // --- Settings & Skills ---
  getSettings(): AppSettings {
    return {
      ...this.data.settings,
      codexAcp: {
        ...DEFAULT_SETTINGS.codexAcp!,
        ...(this.data.settings.codexAcp ?? {})
      },
      reducedTransparency: Boolean(this.data.settings.reducedTransparency),
      memoryEnabled: this.data.settings.memoryEnabled ?? true,
      terminal: {
        ...DEFAULT_SETTINGS.terminal,
        ...(this.data.settings.terminal ?? {})
      },
      voice: {
        ...DEFAULT_SETTINGS.voice,
        ...(this.data.settings.voice ?? {}),
        hasCustomApiKey: this.vault.hasSecret('voice:apiKey')
      },
      searchEngines: this.data.settings.searchEngines.map((e) => ({
        ...e,
        hasApiKey: this.vault.hasSecret(`search:${e.id}`)
      }))
    }
  }

  saveVoiceApiKey(apiKey: string): AppSettings {
    const trimmed = apiKey.trim()
    if (trimmed) {
      this.vault.setSecret('voice:apiKey', trimmed)
    } else {
      this.vault.deleteSecret('voice:apiKey')
    }
    return this.getSettings()
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    this.data.settings = {
      ...this.data.settings,
      ...patch
    }
    this.persist()
    return this.getSettings()
  }

  addWhitelistPrefix(prefix: string): void {
    if (!this.data.settings.commandWhitelist.includes(prefix)) {
      this.data.settings.commandWhitelist.push(prefix)
      this.persist()
    }
  }

  saveSearchKey(engineId: string, apiKey: string): AppSettings {
    this.vault.setSecret(`search:${engineId}`, apiKey.trim())
    const engine = this.data.settings.searchEngines.find((e) => e.id === engineId)
    if (engine && apiKey.trim()) {
      engine.enabled = true
    }
    this.persist()
    return this.getSettings()
  }

  isSkillDisabled(skillId: string): boolean {
    return this.data.disabledSkillIds.includes(skillId)
  }

  setSkillEnabled(skillId: string, enabled: boolean): void {
    if (enabled) {
      this.data.disabledSkillIds = this.data.disabledSkillIds.filter((id) => id !== skillId)
    } else if (!this.data.disabledSkillIds.includes(skillId)) {
      this.data.disabledSkillIds.push(skillId)
    }
    this.persist()
  }

  // --- MCP Servers ---
  listMcpServers(): McpServerConfig[] {
    return structuredClone(this.data.mcpServers ?? [])
  }

  getMcpServer(id: string): McpServerConfig | undefined {
    const found = (this.data.mcpServers ?? []).find((s) => s.id === id)
    return found ? structuredClone(found) : undefined
  }

  saveMcpServer(config: McpServerConfig): McpServerConfig {
    if (!this.data.mcpServers) this.data.mcpServers = []
    const normalized: McpServerConfig = {
      ...config,
      id: config.id?.trim() || `mcp_${crypto.randomUUID().slice(0, 8)}`,
      name: config.name.trim() || 'MCP Server'
    }
    const idx = this.data.mcpServers.findIndex((s) => s.id === normalized.id)
    if (idx >= 0) {
      this.data.mcpServers[idx] = normalized
    } else {
      this.data.mcpServers.push(normalized)
    }
    this.persist()
    return structuredClone(normalized)
  }

  deleteMcpServer(id: string): void {
    if (!this.data.mcpServers) return
    this.data.mcpServers = this.data.mcpServers.filter((s) => s.id !== id)
    this.persist()
  }

  // --- Long-Term Memories ---
  listMemories(filter?: {
    workspaceId?: string
    includeDisabled?: boolean
    forPrompt?: boolean
  }): MemoryItem[] {
    const includeDisabled = filter?.includeDisabled ?? true
    const items = (this.data.memories ?? []).filter((m) => {
      if (!includeDisabled && !m.enabled) return false
      if (filter?.forPrompt) {
        if (m.scope === 'global') return true
        return Boolean(filter.workspaceId && m.workspaceId === filter.workspaceId)
      }
      if (filter?.workspaceId) {
        return m.scope === 'global' || m.workspaceId === filter.workspaceId
      }
      return true
    })
    return structuredClone(
      items.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
    )
  }

  saveMemory(input: MemoryInput): MemoryItem {
    if (!this.data.memories) this.data.memories = []
    const title = input.title.trim()
    const content = input.content.trim()
    if (!title || !content) {
      throw new Error('记忆标题和内容不能为空')
    }
    const now = Date.now()
    const scope: MemoryScope =
      input.scope === 'workspace' && input.workspaceId && input.workspaceId !== 'ws-general'
        ? 'workspace'
        : 'global'
    const workspaceId = scope === 'workspace' ? input.workspaceId : undefined

    if (input.id) {
      const idx = this.data.memories.findIndex((m) => m.id === input.id)
      if (idx >= 0) {
        const prev = this.data.memories[idx]
        const updated: MemoryItem = {
          ...prev,
          title,
          content,
          category: input.category,
          scope,
          workspaceId,
          source: input.source ?? prev.source,
          enabled: input.enabled ?? prev.enabled,
          pinned: input.pinned ?? prev.pinned,
          updatedAt: now
        }
        this.data.memories[idx] = updated
        this.persist()
        return structuredClone(updated)
      }
    }

    const created: MemoryItem = {
      id: `mem_${crypto.randomUUID().slice(0, 8)}`,
      title,
      content,
      category: input.category,
      scope,
      workspaceId,
      source: input.source ?? 'user',
      enabled: input.enabled ?? true,
      pinned: input.pinned ?? false,
      createdAt: now,
      updatedAt: now
    }
    this.data.memories.push(created)
    this.persist()
    return structuredClone(created)
  }

  deleteMemory(id: string): boolean {
    if (!this.data.memories) return false
    const before = this.data.memories.length
    this.data.memories = this.data.memories.filter((m) => m.id !== id)
    if (this.data.memories.length !== before) {
      this.persist()
      return true
    }
    return false
  }

  clearMemories(scope?: MemoryScope): number {
    if (!this.data.memories) return 0
    const before = this.data.memories.length
    if (!scope) {
      this.data.memories = []
    } else {
      this.data.memories = this.data.memories.filter((m) => m.scope !== scope)
    }
    const removed = before - this.data.memories.length
    if (removed > 0) this.persist()
    return removed
  }

  // --- Agent Presets ---
  listAgentPresets(): AgentPreset[] {
    if (!Array.isArray(this.data.agentPresets) || this.data.agentPresets.length === 0) {
      this.data.agentPresets = structuredClone(DEFAULT_AGENT_PRESETS)
      this.persist()
    }
    return structuredClone(this.data.agentPresets)
  }

  getAgentPreset(id: string): AgentPreset | undefined {
    return this.listAgentPresets().find((a) => a.id === id)
  }

  saveAgentPreset(input: AgentPresetInput): AgentPreset {
    if (!Array.isArray(this.data.agentPresets)) {
      this.data.agentPresets = structuredClone(DEFAULT_AGENT_PRESETS)
    }
    const name = input.name.trim()
    const description = input.description.trim()
    if (!name) throw new Error('助手角色名称不能为空')
    const now = Date.now()
    if (input.id) {
      const idx = this.data.agentPresets.findIndex((a) => a.id === input.id)
      if (idx >= 0) {
        const prev = this.data.agentPresets[idx]
        const updated: AgentPreset = {
          ...prev,
          name,
          description: description || prev.description,
          systemPrompt: input.systemPrompt,
          icon: input.icon ?? prev.icon,
          recommendedPermissionMode:
            input.recommendedPermissionMode ?? prev.recommendedPermissionMode,
          updatedAt: now
        }
        this.data.agentPresets[idx] = updated
        this.persist()
        return structuredClone(updated)
      }
    }
    const created: AgentPreset = {
      id: `agent_${crypto.randomUUID().slice(0, 8)}`,
      name,
      description: description || '自定义助手角色',
      systemPrompt: input.systemPrompt,
      icon: input.icon ?? 'robot',
      recommendedPermissionMode: input.recommendedPermissionMode ?? 'standard',
      isBuiltin: false,
      createdAt: now,
      updatedAt: now
    }
    this.data.agentPresets.push(created)
    this.persist()
    return structuredClone(created)
  }

  deleteAgentPreset(id: string): boolean {
    if (!Array.isArray(this.data.agentPresets)) return false
    const target = this.data.agentPresets.find((a) => a.id === id)
    if (!target || target.isBuiltin) return false
    this.data.agentPresets = this.data.agentPresets.filter((a) => a.id !== id)
    for (const s of this.data.sessions) {
      if (s.agentPresetId === id) {
        s.agentPresetId = 'agent-general'
        s.acpSessionId = undefined
      }
    }
    this.persist()
    return true
  }

  resetBuiltinAgentPresets(): AgentPreset[] {
    const customs = (this.data.agentPresets ?? []).filter((a) => !a.isBuiltin)
    this.data.agentPresets = [...structuredClone(DEFAULT_AGENT_PRESETS), ...customs]
    this.persist()
    return this.listAgentPresets()
  }

  // --- Token Usage Analytics ---
  recordUsage(
    input: Omit<UsageRecord, 'id' | 'totalTokens' | 'timestamp'> & { timestamp?: number }
  ): UsageRecord {
    if (!Array.isArray(this.data.usageRecords)) {
      this.data.usageRecords = []
    }
    const inputTokens = Math.max(0, Math.round(input.inputTokens))
    const outputTokens = Math.max(0, Math.round(input.outputTokens))
    const rec: UsageRecord = {
      id: `usg_${crypto.randomUUID().slice(0, 8)}`,
      sessionId: input.sessionId,
      sessionTitle: input.sessionTitle || '未命名对话',
      engineType: input.engineType,
      providerId: input.providerId,
      modelId: input.modelId || 'default',
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      estimated: input.estimated,
      timestamp: input.timestamp ?? Date.now()
    }
    this.data.usageRecords.push(rec)
    if (this.data.usageRecords.length > 2000) {
      this.data.usageRecords = this.data.usageRecords.slice(-2000)
    }
    this.persist()
    return structuredClone(rec)
  }

  getUsageAnalytics(days = 7): UsageAnalytics {
    const records = this.data.usageRecords ?? []
    const now = new Date()
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const cutoff = days > 0 ? startOfToday - (days - 1) * 86400000 : 0
    const filtered = records.filter((r) => r.timestamp >= cutoff)

    const formatDateKey = (ts: number): string => {
      const d = new Date(ts)
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      return `${d.getFullYear()}-${m}-${day}`
    }

    const dailyMap = new Map<string, DailyUsagePoint>()
    if (days > 0) {
      for (let i = days - 1; i >= 0; i--) {
        const key = formatDateKey(startOfToday - i * 86400000)
        dailyMap.set(key, { date: key, inputTokens: 0, outputTokens: 0, totalTokens: 0, turns: 0 })
      }
    }

    const modelMap = new Map<string, ModelUsageSummary>()
    const sessionMap = new Map<string, SessionUsageSummary>()

    let totalInputTokens = 0
    let totalOutputTokens = 0
    let totalTokens = 0
    let estimatedTurns = 0

    for (const r of filtered) {
      totalInputTokens += r.inputTokens
      totalOutputTokens += r.outputTokens
      totalTokens += r.totalTokens
      if (r.estimated) estimatedTurns += 1

      const dk = formatDateKey(r.timestamp)
      const dBucket = dailyMap.get(dk) ?? {
        date: dk,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        turns: 0
      }
      dBucket.inputTokens += r.inputTokens
      dBucket.outputTokens += r.outputTokens
      dBucket.totalTokens += r.totalTokens
      dBucket.turns += 1
      dailyMap.set(dk, dBucket)

      const mKey = `${r.engineType}:${r.providerId}:${r.modelId}`
      const mBucket = modelMap.get(mKey) ?? {
        modelId: r.modelId,
        providerId: r.providerId,
        engineType: r.engineType,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        turns: 0
      }
      mBucket.inputTokens += r.inputTokens
      mBucket.outputTokens += r.outputTokens
      mBucket.totalTokens += r.totalTokens
      mBucket.turns += 1
      modelMap.set(mKey, mBucket)

      const sBucket = sessionMap.get(r.sessionId) ?? {
        sessionId: r.sessionId,
        sessionTitle: r.sessionTitle,
        totalTokens: 0,
        turns: 0,
        lastUsedAt: 0
      }
      sBucket.sessionTitle = r.sessionTitle || sBucket.sessionTitle
      sBucket.totalTokens += r.totalTokens
      sBucket.turns += 1
      sBucket.lastUsedAt = Math.max(sBucket.lastUsedAt, r.timestamp)
      sessionMap.set(r.sessionId, sBucket)
    }

    return {
      days,
      totalInputTokens,
      totalOutputTokens,
      totalTokens,
      totalTurns: filtered.length,
      estimatedTurns,
      daily: [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
      byModel: [...modelMap.values()].sort((a, b) => b.totalTokens - a.totalTokens),
      topSessions: [...sessionMap.values()]
        .sort((a, b) => b.totalTokens - a.totalTokens)
        .slice(0, 8)
    }
  }

  listUsageRecords(sinceTs = 0): UsageRecord[] {
    const records = this.data.usageRecords ?? []
    if (sinceTs <= 0) return structuredClone(records)
    return structuredClone(records.filter((r) => r.timestamp >= sinceTs))
  }

  clearUsageRecords(): number {
    const count = this.data.usageRecords?.length ?? 0
    if (count > 0) {
      this.data.usageRecords = []
      this.persist()
    }
    return count
  }

  // --- Scheduled Tasks ---
  listScheduledTasks(): ScheduledTask[] {
    return structuredClone(
      [...(this.data.scheduledTasks ?? [])].sort((a, b) => b.updatedAt - a.updatedAt)
    )
  }

  getScheduledTask(id: string): ScheduledTask | undefined {
    const found = (this.data.scheduledTasks ?? []).find((t) => t.id === id)
    return found ? structuredClone(found) : undefined
  }

  saveScheduledTask(input: ScheduledTaskInput): ScheduledTask {
    if (!Array.isArray(this.data.scheduledTasks)) {
      this.data.scheduledTasks = []
    }
    const name = input.name.trim()
    const prompt = input.prompt.trim()
    if (!name || !prompt) {
      throw new Error('定时任务名称与执行内容不能为空')
    }
    const intervalMinutes = Math.max(1, Math.min(10080, Math.round(input.intervalMinutes || 60)))
    const now = Date.now()
    const enabled = input.enabled ?? true

    if (input.id) {
      const idx = this.data.scheduledTasks.findIndex((t) => t.id === input.id)
      if (idx >= 0) {
        const prev = this.data.scheduledTasks[idx]
        const updated: ScheduledTask = {
          ...prev,
          name,
          prompt,
          intervalMinutes,
          workspaceId: input.workspaceId ?? prev.workspaceId,
          engineType: input.engineType ?? prev.engineType,
          agentPresetId: input.agentPresetId ?? prev.agentPresetId,
          enabled,
          nextRunAt: enabled
            ? prev.enabled && prev.intervalMinutes === intervalMinutes && prev.nextRunAt
              ? prev.nextRunAt
              : now + intervalMinutes * 60_000
            : undefined,
          updatedAt: now
        }
        this.data.scheduledTasks[idx] = updated
        this.persist()
        return structuredClone(updated)
      }
    }

    const created: ScheduledTask = {
      id: `sch_${crypto.randomUUID().slice(0, 8)}`,
      name,
      prompt,
      intervalMinutes,
      workspaceId: input.workspaceId ?? 'ws-general',
      engineType: input.engineType ?? 'antigravity-acp',
      agentPresetId: input.agentPresetId ?? 'agent-general',
      enabled,
      nextRunAt: enabled ? now + intervalMinutes * 60_000 : undefined,
      lastStatus: 'idle',
      createdAt: now,
      updatedAt: now
    }
    this.data.scheduledTasks.push(created)
    this.persist()
    return structuredClone(created)
  }

  updateScheduledTaskRunState(
    id: string,
    patch: Partial<{
      lastRunAt: number
      nextRunAt: number | undefined
      lastStatus: ScheduledTaskStatus
      lastSessionId: string
      lastError: string | undefined
    }>
  ): void {
    const task = (this.data.scheduledTasks ?? []).find((t) => t.id === id)
    if (!task) return
    Object.assign(task, patch, { updatedAt: Date.now() })
    this.persist()
  }

  deleteScheduledTask(id: string): boolean {
    if (!Array.isArray(this.data.scheduledTasks)) return false
    const before = this.data.scheduledTasks.length
    this.data.scheduledTasks = this.data.scheduledTasks.filter((t) => t.id !== id)
    if (this.data.scheduledTasks.length !== before) {
      this.persist()
      return true
    }
    return false
  }
}
