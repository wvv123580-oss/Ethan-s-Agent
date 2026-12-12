import type {
  MarketplaceFetchResult,
  McpMarketItem,
  SkillMarketItem
} from './marketplace-catalog'
import type { AcpConnectionState, AcpEngineType, AcpSlashCommand, SessionEngineType, ThinkingLevel } from './types/acp'
import type {
  AgentStreamEvent,
  ApprovalDecision,
  BackgroundTaskInfo,
  PermissionMode
} from './types/agent'
import type { AgentPreset, AgentPresetInput } from './types/agent-preset'
import type { DiagnosticsReport } from './types/diagnostics'
import type { GoogleRpcError } from './types/errors'
import type { McpServerConfig, McpServerState } from './types/mcp'
import type { MemoryInput, MemoryItem, MemoryScope } from './types/memory'
import type {
  ImageContentBlock,
  ModelConfig,
  ProviderConfig,
  ProviderInput
} from './types/provider'
import type { ToolDefinition } from './types/tool'
import type { ScheduledTask, ScheduledTaskInput } from './types/schedule'
import type { QuotaSnapshot, UsageAnalytics } from './types/usage'
import type { VoiceTranscribePayload, VoiceTranscribeResult } from './types/voice'
import type {
  AppSettings,
  RuleItem,
  SessionDetail,
  SessionSearchHit,
  SessionSummary,
  SkillInput,
  SkillItem,
  Workspace,
  WorkspaceFileEntry
} from './types/workspace'

export const IPC_CHANNELS = {
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE_TOGGLE: 'window:maximizeToggle',
  WINDOW_CLOSE: 'window:close',
  WINDOW_IS_MAXIMIZED: 'window:isMaximized',
  APP_CHECK_UPDATE: 'app:checkUpdate',

  WORKSPACE_LIST: 'workspace:list',
  WORKSPACE_PICK_DIR: 'workspace:pickDir',
  WORKSPACE_CREATE: 'workspace:create',
  WORKSPACE_DELETE: 'workspace:delete',
  WORKSPACE_LIST_FILES: 'workspace:listFiles',
  WORKSPACE_SEARCH_FILES: 'workspace:searchFiles',
  WORKSPACE_READ_FILE: 'workspace:readFile',
  WORKSPACE_EXEC_COMMAND: 'workspace:execCommand',
  WORKSPACE_STOP_COMMAND: 'workspace:stopCommand',
  WORKSPACE_COMMAND_OUTPUT: 'workspace:commandOutput',
  WORKSPACE_RULES_SKILLS: 'workspace:rulesSkills',

  SHELL_OPEN_EXTERNAL: 'shell:openExternal',
  SHELL_OPEN_PATH: 'shell:openPath',
  WEB_FETCH_PREVIEW: 'web:fetchPreview',

  SESSION_LIST: 'session:list',
  SESSION_GET: 'session:get',
  SESSION_CREATE: 'session:create',
  SESSION_UPDATE: 'session:update',
  SESSION_SET_ENGINE: 'session:setEngine',
  SESSION_DELETE: 'session:delete',
  SESSION_FORK: 'session:fork',
  SESSION_EXPORT_MD: 'session:exportMd',
  SESSION_SEARCH: 'session:search',
  SESSION_INSPECT: 'session:inspect',
  DEVELOPMENT_LIST: 'development:list',
  DEVELOPMENT_WATCH: 'development:watch',
  WORKFLOW_INSPECT:'workflow:inspect',
  WORKFLOW_RECOVERY:'workflow:recovery',
  CHAT_SUBMISSIONS:'chat:submissions',
  CHAT_RECOVER_SUBMISSION:'chat:recover-submission',
  CHAT_DISMISS_SUBMISSION:'chat:dismiss-submission',
  DEVELOPMENT_CREATE: 'development:create',
  DEVELOPMENT_APPLY: 'development:apply',
  DEVELOPMENT_VERIFY: 'development:verify',
  DEVELOPMENT_CANCEL: 'development:cancel',
  DEVELOPMENT_VISUAL: 'development:visual',
  DEVELOPMENT_ROLLBACK: 'development:rollback',
  DEVELOPMENT_REMOVE: 'development:remove',

  CHAT_SEND: 'chat:send',
  CHAT_RETRY: 'chat:retry',
  CHAT_ABORT: 'chat:abort',
  CHAT_APPROVE: 'chat:approve',
  CHAT_COMPACT: 'chat:compact',
  CHAT_ENHANCE_PROMPT: 'chat:enhancePrompt',
  CHAT_ENHANCE_PROMPT_CANCEL: 'chat:enhancePromptCancel',
  CHAT_ENHANCE_PROMPT_STREAM: 'chat:enhancePromptStream',
  CHAT_STREAM_EVENT: 'chat:streamEvent',

  PROVIDER_LIST: 'provider:list',
  PROVIDER_SAVE: 'provider:save',
  PROVIDER_DELETE: 'provider:delete',
  PROVIDER_TEST: 'provider:test',
  PROVIDER_FETCH_MODELS: 'provider:fetchModels',

  SNAPSHOT_UNDO_FILE: 'snapshot:undoFile',
  SNAPSHOT_UNDO_TURN: 'snapshot:undoTurn',

  TASK_LIST: 'task:list',
  TASK_STOP: 'task:stop',

  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_SAVE_SEARCH_KEY: 'settings:saveSearchKey',
  SETTINGS_TOGGLE_SKILL: 'settings:toggleSkill',

  MCP_LIST: 'mcp:list',
  MCP_SAVE: 'mcp:save',
  MCP_DELETE: 'mcp:delete',
  MCP_CONNECT: 'mcp:connect',
  MCP_DISCONNECT: 'mcp:disconnect',

  ACP_STATUS: 'acp:status',
  ACP_SESSION_COMMANDS: 'acp:session-commands',
  ACP_CHECK: 'acp:check',
  ACP_CONNECT: 'acp:connect',
  ACP_DISCONNECT: 'acp:disconnect',
  ACP_SET_CONFIG_OPTION: 'acp:setConfigOption',
  ACP_PICK_BINARY: 'acp:pickBinary',
  ACP_LAUNCH_DESKTOP: 'acp:launchDesktop',
  ACP_INSTALL_CLI: 'acp:installCli',
  ACP_OPEN_USAGE_TERMINAL: 'acp:openUsageTerminal',

  MEMORY_LIST: 'memory:list',
  MEMORY_SAVE: 'memory:save',
  MEMORY_DELETE: 'memory:delete',
  MEMORY_CLEAR: 'memory:clear',

  SKILL_SAVE: 'skill:save',
  SKILL_DELETE: 'skill:delete',
  SKILL_OPEN_DIR: 'skill:openDir',

  DIAGNOSTICS_RUN: 'diagnostics:run',
  DIAGNOSTICS_OPEN_DATA_DIR: 'diagnostics:openDataDir',

  AGENT_LIST: 'agent:list',
  AGENT_SAVE: 'agent:save',
  AGENT_DELETE: 'agent:delete',
  AGENT_RESET: 'agent:reset',

  VOICE_TRANSCRIBE: 'voice:transcribe',
  VOICE_SAVE_KEY: 'voice:saveKey',

  USAGE_ANALYTICS: 'usage:analytics',
  USAGE_CLEAR: 'usage:clear',
  USAGE_QUOTA: 'usage:quota',

  SCHEDULE_LIST: 'schedule:list',
  SCHEDULE_SAVE: 'schedule:save',
  SCHEDULE_DELETE: 'schedule:delete',
  SCHEDULE_RUN_NOW: 'schedule:runNow',

  TOOL_LIST: 'tool:list',

  MARKETPLACE_FETCH_MCPS: 'marketplace:fetchMcps',
  MARKETPLACE_FETCH_SKILLS: 'marketplace:fetchSkills',
  MARKETPLACE_FETCH_SKILL_CONTENT: 'marketplace:fetchSkillContent'
} as const

export interface WorkspaceCommandOutputEvent {
  runId: string
  chunk?: string
  done?: boolean
  exitCode?: number | null
  durationMs?: number
  isError?: boolean
  aborted?: boolean
}

export interface PromptEnhanceStreamEvent {
  requestId: string
  delta?: string
  done?: boolean
  aborted?: boolean
  mode?: 'ai' | 'local'
  modelLabel?: string
  error?: string
}

export interface SendMessagePayload {
  command?: string
  confirmedSkills?: string[]
  turnId?: string
  sessionId: string
  text: string
  attachments?: {
    files: string[]
    images: ImageContentBlock[]
    skills?: string[]
  }
}

export interface ElectronAPI {
  workflow: {
    inspect:(sid:string)=>Promise<import('./types/workflow').WorkflowInspection>
    recovery:(sid:string,resetBudget?:boolean)=>Promise<string>
  }
  development: {
    watch: (sessionId: string) => Promise<{id:string;version:string;active:boolean}[]>
    rollback: (sessionId: string, id: string) => Promise<void>
    remove: (sessionId: string, id: string) => Promise<void>
    list: (sessionId: string) => Promise<import('./types/execution').DevelopmentJob[]>
    create: (sessionId: string, tasks: string[], files: string[]) => Promise<import('./types/execution').DevelopmentJob>
    apply: (sessionId: string, id: string) => Promise<boolean>
    verify: (sessionId: string, command: string, id?: string, taskIndex?: number) => Promise<import('./types/execution').DevelopmentJob>
    cancel: (sessionId: string, id: string) => Promise<void>
    visual: (sessionId: string, url: string, id: string) => Promise<import('./types/execution').DevelopmentJob>
  }
  window: {
    minimize: () => Promise<void>
    maximizeToggle: () => Promise<boolean>
    close: () => Promise<void>
    isMaximized: () => Promise<boolean>
    checkUpdate: (force?: boolean) => Promise<{
      hasUpdate: boolean
      currentVersion: string
      latestVersion?: string
      releaseUrl?: string
      checkedAt: number
    }>
  }
  workspace: {
    list: () => Promise<Workspace[]>
    pickDirectory: () => Promise<string | null>
    create: (name: string, rootPath: string | null) => Promise<Workspace>
    delete: (id: string) => Promise<void>
    listFiles: (workspaceId: string) => Promise<WorkspaceFileEntry[]>
    searchFiles: (workspaceId: string, query: string) => Promise<string[]>
    readFile: (
      workspaceId: string,
      relativePath: string
    ) => Promise<{
      ok: boolean
      content?: string
      dataUrl?: string
      isImage?: boolean
      mimeType?: string
      size?: number
      truncated?: boolean
      fullPath?: string
      previewUrl?: string
      error?: string
    }>
    execCommand: (
      workspaceId: string,
      command: string,
      runId?: string
    ) => Promise<{
      ok: boolean
      runId?: string
      output: string
      exitCode: number | null
      durationMs: number
      isError?: boolean
      aborted?: boolean
    }>
    stopCommand: (runId: string) => Promise<{ ok: boolean }>
    onCommandOutput: (listener: (event: WorkspaceCommandOutputEvent) => void) => () => void
    getRulesAndSkills: (workspaceId: string) => Promise<{ rules: RuleItem[]; skills: SkillItem[] }>
  }
  shell: {
    openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>
    openPath: (
      targetPath: string,
      options?: { reveal?: boolean; workspaceId?: string }
    ) => Promise<{ ok: boolean; error?: string }>
  }
  web: {
    fetchPreview: (url: string) => Promise<{
      ok: boolean
      preview?: {
        id: string
        url: string
        title: string
        domain: string
        markdown: string
        fetchedAt: number
        fetchedVia: 'http' | 'electron-window'
      }
      error?: string
    }>
  }
  session: {
    inspect: (sessionId: string) => Promise<import('./types/execution').SessionInspection>
    list: (workspaceId?: string) => Promise<SessionSummary[]>
    get: (sessionId: string) => Promise<SessionDetail | null>
    create: (input: {
      workspaceId: string
      title?: string
      engineType?: SessionEngineType
      providerId?: string
      modelId?: string
      thinkingLevel?: ThinkingLevel
      permissionMode?: PermissionMode
      agentPresetId?: string
    }) => Promise<SessionDetail>
    update: (
      sessionId: string,
      patch: Partial<
        Pick<
          SessionSummary,
          | 'workspaceId'
          | 'title'
          | 'pinned'
          | 'agentPresetId'
          | 'providerId'
          | 'modelId'
          | 'thinkingLevel'
          | 'permissionMode'
        >
      >
    ) => Promise<SessionSummary>
    setEngine: (
      sessionId: string,
      engineType: SessionEngineType
    ) => Promise<{ ok: boolean; session?: SessionSummary; error?: GoogleRpcError }>
    delete: (sessionId: string) => Promise<void>
    fork: (sessionId: string, upToMessageId?: string) => Promise<SessionDetail>
    exportMarkdown: (sessionId: string) => Promise<{ ok: boolean; filePath?: string }>
    search: (query: string, limit?: number) => Promise<SessionSearchHit[]>
  }
  chat: {
    submissions:(sid:string)=>Promise<import('./types/workflow').SubmissionRecord[]>
    recoverSubmission:(sid:string,id:string)=>Promise<SendMessagePayload>
    dismissSubmission:(sid:string,id:string)=>Promise<void>
    send: (payload: SendMessagePayload) => Promise<{ turnId: string }>
    retry: (sessionId: string, assistantMessageId: string, turnId?: string) => Promise<{ turnId: string }>
    abort: (sessionId: string) => Promise<void>
    approve: (
      approvalId: string,
      decision: ApprovalDecision,
      customPrefix?: string
    ) => Promise<void>
    compact: (sessionId: string) => Promise<{
      summary: string
      beforeTokens: number
      afterTokens: number
    }>
    enhancePrompt: (
      draft: string,
      sessionId?: string,
      requestId?: string
    ) => Promise<{
      ok: boolean
      text: string
      mode: 'ai' | 'local'
      modelLabel?: string
      aborted?: boolean
    }>
    cancelEnhancePrompt: (requestId: string) => Promise<void>
    onEnhancePromptStream: (listener: (event: PromptEnhanceStreamEvent) => void) => () => void
    onStreamEvent: (listener: (event: AgentStreamEvent) => void) => () => void
  }
  provider: {
    list: () => Promise<ProviderConfig[]>
    save: (input: ProviderInput) => Promise<ProviderConfig>
    delete: (providerId: string) => Promise<void>
    testConnection: (
      providerId: string
    ) => Promise<{ ok: boolean; latencyMs: number; message: string; googleError?: GoogleRpcError }>
    fetchModels: (providerId: string) => Promise<ModelConfig[]>
  }
  snapshot: {
    undoFile: (snapshotId: string) => Promise<{ ok: boolean; message: string }>
    undoTurn: (sessionId: string, turnId: string) => Promise<{ ok: boolean; count: number }>
  }
  task: {
    list: () => Promise<BackgroundTaskInfo[]>
    stop: (taskId: string) => Promise<boolean>
  }
  settings: {
    get: () => Promise<AppSettings>
    update: (patch: Partial<AppSettings>) => Promise<AppSettings>
    saveSearchKey: (engineId: string, apiKey: string) => Promise<AppSettings>
    toggleSkill: (skillId: string, enabled: boolean) => Promise<void>
  }
  mcp: {
    list: () => Promise<McpServerState[]>
    save: (config: McpServerConfig) => Promise<McpServerState>
    delete: (serverId: string) => Promise<void>
    connect: (serverId: string) => Promise<McpServerState>
    disconnect: (serverId: string) => Promise<McpServerState | null>
  }
  acp: {
    status: (engineType?: AcpEngineType) => Promise<AcpConnectionState>
    sessionCommands: (sessionId: string) => Promise<AcpSlashCommand[]>
    check: (engineType?: AcpEngineType) => Promise<AcpConnectionState>
    connect: (workspaceId?: string, engineType?: AcpEngineType) => Promise<AcpConnectionState>
    disconnect: (engineType?: AcpEngineType) => Promise<AcpConnectionState>
    setConfigOption: (
      sessionId: string,
      configId: string,
      value: string,
      engineType?: AcpEngineType
    ) => Promise<{ ok: boolean; state?: AcpConnectionState; error?: GoogleRpcError }>
    pickBinary: (engineType?: AcpEngineType) => Promise<string | null>
    launchDesktop: () => Promise<{ ok: boolean; error?: string }>
    installOfficialCli: (engineType?: AcpEngineType) => Promise<{
      ok: boolean
      output: string
      state: AcpConnectionState
    }>
    openUsageTerminal: (engineType?: AcpEngineType) => Promise<{ ok: boolean; error?: string }>
  }
  memory: {
    list: () => Promise<MemoryItem[]>
    save: (input: MemoryInput) => Promise<MemoryItem>
    delete: (id: string) => Promise<boolean>
    clear: (scope?: MemoryScope) => Promise<number>
  }
  skills: {
    save: (input: SkillInput) => Promise<SkillItem>
    delete: (skillId: string) => Promise<boolean>
    openDir: (workspaceId?: string) => Promise<{ ok: boolean; path?: string }>
  }
  diagnostics: {
    run: (options?: { checkNetwork?: boolean }) => Promise<DiagnosticsReport>
    openDataDir: () => Promise<{ ok: boolean; path?: string }>
  }
  agents: {
    list: () => Promise<AgentPreset[]>
    save: (input: AgentPresetInput) => Promise<AgentPreset>
    delete: (id: string) => Promise<boolean>
    resetBuiltins: () => Promise<AgentPreset[]>
  }
  voice: {
    transcribe: (payload: VoiceTranscribePayload) => Promise<VoiceTranscribeResult>
    saveKey: (apiKey: string) => Promise<AppSettings>
  }
  usage: {
    analytics: (days?: number) => Promise<UsageAnalytics>
    clear: () => Promise<number>
    quota: (forceRefresh?: boolean) => Promise<QuotaSnapshot>
  }
  schedules: {
    list: () => Promise<ScheduledTask[]>
    save: (input: ScheduledTaskInput) => Promise<ScheduledTask>
    delete: (id: string) => Promise<boolean>
    runNow: (id: string) => Promise<{ ok: boolean; sessionId?: string; error?: string }>
  }
  tools: {
    list: () => Promise<ToolDefinition[]>
  }
  marketplace: {
    fetchMcps: (options?: {
      query?: string
      forceRefresh?: boolean
    }) => Promise<MarketplaceFetchResult<McpMarketItem>>
    fetchSkills: (options?: {
      query?: string
      forceRefresh?: boolean
    }) => Promise<MarketplaceFetchResult<SkillMarketItem>>
    fetchSkillContent: (rawUrl: string) => Promise<{ ok: boolean; content?: string; error?: string }>
  }
}
