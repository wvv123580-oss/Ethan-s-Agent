import { contextBridge, ipcRenderer } from 'electron'
import {
  IPC_CHANNELS,
  type ElectronAPI,
  type PromptEnhanceStreamEvent,
  type SendMessagePayload,
  type WorkspaceCommandOutputEvent
} from '../shared/ipc-channels'
import type { SessionEngineType, ThinkingLevel } from '../shared/types/acp'
import type { AgentStreamEvent, ApprovalDecision, PermissionMode } from '../shared/types/agent'
import type { AgentPresetInput } from '../shared/types/agent-preset'
import type { McpServerConfig } from '../shared/types/mcp'
import type { MemoryInput, MemoryScope } from '../shared/types/memory'
import type { ProviderInput } from '../shared/types/provider'
import type { ScheduledTaskInput } from '../shared/types/schedule'
import type { VoiceTranscribePayload } from '../shared/types/voice'
import type { AppSettings, SkillInput } from '../shared/types/workspace'

const api: ElectronAPI = {
  workflow:{inspect:sid=>ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_INSPECT,sid),recovery:(sid,reset)=>ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_RECOVERY,sid,reset)},
  development: {
    watch: (sid) => ipcRenderer.invoke(IPC_CHANNELS.DEVELOPMENT_WATCH,sid),
    rollback: (sid,id) => ipcRenderer.invoke(IPC_CHANNELS.DEVELOPMENT_ROLLBACK,sid,id),
    remove: (sid,id) => ipcRenderer.invoke(IPC_CHANNELS.DEVELOPMENT_REMOVE,sid,id),
    list: (sid) => ipcRenderer.invoke(IPC_CHANNELS.DEVELOPMENT_LIST,sid),
    create: (sid,tasks,files) => ipcRenderer.invoke(IPC_CHANNELS.DEVELOPMENT_CREATE,sid,tasks,files),
    apply: (sid,id) => ipcRenderer.invoke(IPC_CHANNELS.DEVELOPMENT_APPLY,sid,id),
    verify: (sid,command,id,index) => ipcRenderer.invoke(IPC_CHANNELS.DEVELOPMENT_VERIFY,sid,command,id,index),
    cancel: (sid,id) => ipcRenderer.invoke(IPC_CHANNELS.DEVELOPMENT_CANCEL,sid,id),
    visual: (sid,url,id) => ipcRenderer.invoke(IPC_CHANNELS.DEVELOPMENT_VISUAL,sid,url,id)
  },
  window: {
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    maximizeToggle: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE_TOGGLE),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    isMaximized: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_IS_MAXIMIZED),
    checkUpdate: (force?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.APP_CHECK_UPDATE, force)
  },
  workspace: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_LIST),
    pickDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_PICK_DIR),
    create: (name: string, rootPath: string | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_CREATE, name, rootPath),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_DELETE, id),
    listFiles: (workspaceId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_LIST_FILES, workspaceId),
    searchFiles: (workspaceId: string, query: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_SEARCH_FILES, workspaceId, query),
    readFile: (workspaceId: string, relativePath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_READ_FILE, workspaceId, relativePath),
    execCommand: (workspaceId: string, command: string, runId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_EXEC_COMMAND, workspaceId, command, runId),
    stopCommand: (runId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_STOP_COMMAND, runId),
    onCommandOutput: (listener: (event: WorkspaceCommandOutputEvent) => void) => {
      const handler = (_: Electron.IpcRendererEvent, event: WorkspaceCommandOutputEvent): void => {
        listener(event)
      }
      ipcRenderer.on(IPC_CHANNELS.WORKSPACE_COMMAND_OUTPUT, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.WORKSPACE_COMMAND_OUTPUT, handler)
      }
    },
    getRulesAndSkills: (workspaceId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_RULES_SKILLS, workspaceId)
  },
  shell: {
    openExternal: (url: string) => ipcRenderer.invoke(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, url),
    openPath: (targetPath: string, options?: { reveal?: boolean; workspaceId?: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHELL_OPEN_PATH, targetPath, options)
  },
  web: {
    fetchPreview: (url: string) => ipcRenderer.invoke(IPC_CHANNELS.WEB_FETCH_PREVIEW, url)
  },
  session: {
    inspect: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.SESSION_INSPECT, sessionId),
    list: (workspaceId?: string) => ipcRenderer.invoke(IPC_CHANNELS.SESSION_LIST, workspaceId),
    get: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.SESSION_GET, sessionId),
    create: (input: {
      workspaceId: string
      title?: string
      engineType?: SessionEngineType
      providerId?: string
      modelId?: string
      thinkingLevel?: ThinkingLevel
      permissionMode?: PermissionMode
      agentPresetId?: string
    }) => ipcRenderer.invoke(IPC_CHANNELS.SESSION_CREATE, input),
    update: (sessionId, patch) =>
      ipcRenderer.invoke(IPC_CHANNELS.SESSION_UPDATE, sessionId, patch),
    setEngine: (sessionId: string, engineType: SessionEngineType) =>
      ipcRenderer.invoke(IPC_CHANNELS.SESSION_SET_ENGINE, sessionId, engineType),
    delete: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.SESSION_DELETE, sessionId),
    fork: (sessionId: string, upToMessageId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SESSION_FORK, sessionId, upToMessageId),
    exportMarkdown: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SESSION_EXPORT_MD, sessionId),
    search: (query: string, limit?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.SESSION_SEARCH, query, limit)
  },
  chat: {
    submissions:sid=>ipcRenderer.invoke(IPC_CHANNELS.CHAT_SUBMISSIONS,sid),
    recoverSubmission:(sid,id)=>ipcRenderer.invoke(IPC_CHANNELS.CHAT_RECOVER_SUBMISSION,sid,id),
    dismissSubmission:(sid,id)=>ipcRenderer.invoke(IPC_CHANNELS.CHAT_DISMISS_SUBMISSION,sid,id),
    send: (payload: SendMessagePayload) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_SEND, payload),
    retry: (sessionId: string, assistantMessageId: string, turnId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CHAT_RETRY, sessionId, assistantMessageId, turnId),
    abort: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_ABORT, sessionId),
    approve: (approvalId: string, decision: ApprovalDecision, customPrefix?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CHAT_APPROVE, approvalId, decision, customPrefix),
    compact: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_COMPACT, sessionId),
    enhancePrompt: (draft: string, sessionId?: string, requestId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CHAT_ENHANCE_PROMPT, draft, sessionId, requestId),
    cancelEnhancePrompt: (requestId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CHAT_ENHANCE_PROMPT_CANCEL, requestId),
    onEnhancePromptStream: (listener: (event: PromptEnhanceStreamEvent) => void) => {
      const handler = (_: Electron.IpcRendererEvent, event: PromptEnhanceStreamEvent): void => {
        listener(event)
      }
      ipcRenderer.on(IPC_CHANNELS.CHAT_ENHANCE_PROMPT_STREAM, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.CHAT_ENHANCE_PROMPT_STREAM, handler)
      }
    },
    onStreamEvent: (listener: (event: AgentStreamEvent) => void) => {
      const handler = (_: Electron.IpcRendererEvent, event: AgentStreamEvent): void => {
        listener(event)
      }
      ipcRenderer.on(IPC_CHANNELS.CHAT_STREAM_EVENT, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.CHAT_STREAM_EVENT, handler)
      }
    }
  },
  provider: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_LIST),
    save: (input: ProviderInput) => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_SAVE, input),
    delete: (providerId: string) => ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_DELETE, providerId),
    testConnection: (providerId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_TEST, providerId),
    fetchModels: (providerId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDER_FETCH_MODELS, providerId)
  },
  snapshot: {
    undoFile: (snapshotId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SNAPSHOT_UNDO_FILE, snapshotId),
    undoTurn: (sessionId: string, turnId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SNAPSHOT_UNDO_TURN, sessionId, turnId)
  },
  task: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.TASK_LIST),
    stop: (taskId: string) => ipcRenderer.invoke(IPC_CHANNELS.TASK_STOP, taskId)
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    update: (patch: Partial<AppSettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
    saveSearchKey: (engineId: string, apiKey: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SAVE_SEARCH_KEY, engineId, apiKey),
    toggleSkill: (skillId: string, enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_TOGGLE_SKILL, skillId, enabled)
  },
  mcp: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.MCP_LIST),
    save: (config: McpServerConfig) => ipcRenderer.invoke(IPC_CHANNELS.MCP_SAVE, config),
    delete: (serverId: string) => ipcRenderer.invoke(IPC_CHANNELS.MCP_DELETE, serverId),
    connect: (serverId: string) => ipcRenderer.invoke(IPC_CHANNELS.MCP_CONNECT, serverId),
    disconnect: (serverId: string) => ipcRenderer.invoke(IPC_CHANNELS.MCP_DISCONNECT, serverId)
  },
  acp: {
    sessionCommands: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.ACP_SESSION_COMMANDS, sessionId),
    status: (engineType?: 'antigravity-acp' | 'codex-acp') =>
      ipcRenderer.invoke(IPC_CHANNELS.ACP_STATUS, engineType),
    check: (engineType?: 'antigravity-acp' | 'codex-acp') =>
      ipcRenderer.invoke(IPC_CHANNELS.ACP_CHECK, engineType),
    connect: (workspaceId?: string, engineType?: 'antigravity-acp' | 'codex-acp') =>
      ipcRenderer.invoke(IPC_CHANNELS.ACP_CONNECT, workspaceId, engineType),
    disconnect: (engineType?: 'antigravity-acp' | 'codex-acp') =>
      ipcRenderer.invoke(IPC_CHANNELS.ACP_DISCONNECT, engineType),
    setConfigOption: (
      sessionId: string,
      configId: string,
      value: string,
      engineType?: 'antigravity-acp' | 'codex-acp'
    ) => ipcRenderer.invoke(IPC_CHANNELS.ACP_SET_CONFIG_OPTION, sessionId, configId, value, engineType),
    pickBinary: (engineType?: 'antigravity-acp' | 'codex-acp') =>
      ipcRenderer.invoke(IPC_CHANNELS.ACP_PICK_BINARY, engineType),
    launchDesktop: () => ipcRenderer.invoke(IPC_CHANNELS.ACP_LAUNCH_DESKTOP),
    installOfficialCli: (engineType?: 'antigravity-acp' | 'codex-acp') =>
      ipcRenderer.invoke(IPC_CHANNELS.ACP_INSTALL_CLI, engineType),
    openUsageTerminal: (engineType?: 'antigravity-acp' | 'codex-acp') =>
      ipcRenderer.invoke(IPC_CHANNELS.ACP_OPEN_USAGE_TERMINAL, engineType)
  },
  memory: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_LIST),
    save: (input: MemoryInput) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_SAVE, input),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_DELETE, id),
    clear: (scope?: MemoryScope) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_CLEAR, scope)
  },
  skills: {
    save: (input: SkillInput) => ipcRenderer.invoke(IPC_CHANNELS.SKILL_SAVE, input),
    delete: (skillId: string) => ipcRenderer.invoke(IPC_CHANNELS.SKILL_DELETE, skillId),
    openDir: (workspaceId?: string) => ipcRenderer.invoke(IPC_CHANNELS.SKILL_OPEN_DIR, workspaceId)
  },
  diagnostics: {
    run: (options?: { checkNetwork?: boolean }) =>
      ipcRenderer.invoke(IPC_CHANNELS.DIAGNOSTICS_RUN, options),
    openDataDir: () => ipcRenderer.invoke(IPC_CHANNELS.DIAGNOSTICS_OPEN_DATA_DIR)
  },
  agents: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.AGENT_LIST),
    save: (input: AgentPresetInput) => ipcRenderer.invoke(IPC_CHANNELS.AGENT_SAVE, input),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.AGENT_DELETE, id),
    resetBuiltins: () => ipcRenderer.invoke(IPC_CHANNELS.AGENT_RESET)
  },
  voice: {
    transcribe: (payload: VoiceTranscribePayload) =>
      ipcRenderer.invoke(IPC_CHANNELS.VOICE_TRANSCRIBE, payload),
    saveKey: (apiKey: string) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_SAVE_KEY, apiKey)
  },
  usage: {
    analytics: (days?: number) => ipcRenderer.invoke(IPC_CHANNELS.USAGE_ANALYTICS, days),
    clear: () => ipcRenderer.invoke(IPC_CHANNELS.USAGE_CLEAR),
    quota: (forceRefresh?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.USAGE_QUOTA, forceRefresh)
  },
  schedules: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULE_LIST),
    save: (input: ScheduledTaskInput) => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULE_SAVE, input),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULE_DELETE, id),
    runNow: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SCHEDULE_RUN_NOW, id)
  },
  tools: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIST)
  },
  marketplace: {
    fetchMcps: (options?: { query?: string; forceRefresh?: boolean }) =>
      ipcRenderer.invoke(IPC_CHANNELS.MARKETPLACE_FETCH_MCPS, options),
    fetchSkills: (options?: { query?: string; forceRefresh?: boolean }) =>
      ipcRenderer.invoke(IPC_CHANNELS.MARKETPLACE_FETCH_SKILLS, options),
    fetchSkillContent: (rawUrl: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MARKETPLACE_FETCH_SKILL_CONTENT, rawUrl)
  }
}

contextBridge.exposeInMainWorld('api', api)
