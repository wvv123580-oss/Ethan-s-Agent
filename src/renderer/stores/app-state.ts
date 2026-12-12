import type { AcpConnectionState, AcpEngineType, SessionEngineType, ThinkingLevel } from '../../shared/types/acp';
import type { WorkspaceCommandOutputEvent } from '../../shared/ipc-channels';
import type { AgentStatus, AgentStreamEvent, ApprovalDecision, ApprovalRequest, BackgroundTaskInfo, PermissionMode, WebPreviewRecord } from '../../shared/types/agent';
import type { AgentPreset, AgentPresetInput } from '../../shared/types/agent-preset';
import type { DiagnosticsReport } from '../../shared/types/diagnostics';
import type { GoogleRpcError } from '../../shared/types/errors';
import type { McpServerConfig, McpServerState } from '../../shared/types/mcp';
import type { MemoryInput, MemoryItem, MemoryScope } from '../../shared/types/memory';
import type { ImageContentBlock, ProviderConfig, ProviderInput } from '../../shared/types/provider';
import type { ToolDefinition } from '../../shared/types/tool';
import type { ScheduledTask, ScheduledTaskInput } from '../../shared/types/schedule';
import type { QuotaSnapshot, UsageAnalytics } from '../../shared/types/usage';
import type { AppSettings, RuleItem, SessionDetail, SessionSummary, SkillInput, SkillItem, Workspace, WorkspaceFileEntry } from '../../shared/types/workspace';

export type DrawerTab = 'files' | 'terminal' | 'preview'
export interface PreviewTarget {
  kind: 'url' | 'file'
  title: string
  url?: string
  filePath?: string
}
export type PrimaryView = 'dashboard' | 'sessions' | 'projects'
export type SettingsTab =
  | 'acp'
  | 'providers'
  | 'prompt-enhancer'
  | 'agents'
  | 'tasks'
  | 'memory'
  | 'skills'
  | 'voice'
  | 'terminal'
  | 'mcp'
  | 'search'
  | 'permissions'
  | 'usage'
  | 'general'

export interface LiveToolItem {
  toolCallId: string
  name: string
  input: Record<string, unknown>
  status: 'running' | 'done' | 'error'
  output: string
  durationMs?: number
  metadata?: Record<string, unknown>
}

export interface LiveThinkingSegment {
  id: string
  text: string
  startedAt: number
  endedAt?: number
  afterToolCount: number
}

export type LiveOrderedItem =
  | { type: 'thinking'; segmentId: string }
  | { type: 'tool'; toolCallId: string }
  | { type: 'text'; id: string; text: string }

export interface LiveStreamState {
  turnId: string
  startedAt: number
  firstTokenAt?: number
  ttftMs?: number
  thinking: string
  thinkingSegments: LiveThinkingSegment[]
  text: string
  tools: LiveToolItem[]
  orderedItems: LiveOrderedItem[]
}

export interface CommandLogItem {
  id: string
  command: string
  output: string
  running?: boolean
  aborted?: boolean
  isError?: boolean
  durationMs?: number
  createdAt: number
}

export interface AppStoreState {
  primaryView: PrimaryView
  focusedProjectId: string | null
  openPrimaryView: (view: PrimaryView, projectId?: string) => void
  initialized: boolean
  workspaces: Workspace[]
  activeWorkspaceId: string
  sessions: SessionSummary[]
  openTabIds: string[]
  activeSession: SessionDetail | null
  providers: ProviderConfig[]
  mcpServers: McpServerState[]
  acpState: AcpConnectionState | null
  codexAcpState: AcpConnectionState | null
  registeredTools: ToolDefinition[]
  settings: AppSettings | null
  workspaceFiles: WorkspaceFileEntry[]
  rules: RuleItem[]
  skills: SkillItem[]
  memories: MemoryItem[]
  agentPresets: AgentPreset[]
  scheduledTasks: ScheduledTask[]
  usageAnalytics: UsageAnalytics | null
  usageDays: 7 | 30 | 0
  quotaSnapshot: QuotaSnapshot | null
  quotaLoading: boolean
  diagnosticsReport: DiagnosticsReport | null
  backgroundTasks: BackgroundTaskInfo[]
  webPreviewsBySession: Record<string, WebPreviewRecord[]>
  commandLogsBySession: Record<string, CommandLogItem[]>
  webPreviews: WebPreviewRecord[]
  commandLogs: CommandLogItem[]

  // Live streaming & approvals isolated per session + active projection
  liveStreamsBySession: Record<string, LiveStreamState | null>
  agentStatusBySession: Record<string, AgentStatus>
  pendingApprovalsBySession: Record<string, ApprovalRequest | null>
  errorsBySession: Record<string, { message: string; googleError: GoogleRpcError } | null>
  agentStatus: AgentStatus
  liveStream: LiveStreamState | null
  pendingApproval: ApprovalRequest | null
  lastError: string | null
  lastGoogleError: GoogleRpcError | null
  compactNotice: string | null
  toastNotice: string | null
  stepLimitReachedSessionId: string | null

  // UI layout state
  sidebarOpen: boolean
  sidebarGroupMode: 'project' | 'time'
  chatViewMode: 'chat' | 'trace'
  drawerOpen: boolean
  drawerTab: DrawerTab
  drawerWidth: number
  selectedFilePreviewPath: string | null
  selectedDiffSnapshotId: string | null
  previewTarget: PreviewTarget | null
  settingsOpen: boolean
  settingsTab: SettingsTab
  openSystemTabs: SettingsTab[]
  cmdkOpen: boolean
  pendingJumpMessageId: string | null
  scrollToBottomNonce: number
  workspaceChangeRevision: number

  // Actions
  bootstrap: () => Promise<void>
  handleStreamEvent: (event: AgentStreamEvent) => void
  handleCommandOutput: (event: WorkspaceCommandOutputEvent) => void
  bindFolderToActiveSession: () => Promise<void>
  setActiveSessionWorkspace: (workspaceId: string) => Promise<void>
  unbindActiveSessionWorkspace: () => Promise<void>
  selectSession: (sessionId: string) => Promise<void>
  jumpToSessionMessage: (sessionId: string, messageId: string) => Promise<void>
  clearPendingJumpMessage: () => void
  requestScrollToBottom: () => void
  closeSessionTab: (sessionId: string) => void
  createNewSession: (
    engineType?: SessionEngineType,
    workspaceId?: string,
    agentPresetId?: string
  ) => Promise<void>
  renameSession: (sessionId: string, title: string) => Promise<void>
  togglePinSession: (sessionId: string) => Promise<void>
  setSessionAgentPreset: (agentPresetId: string) => Promise<void>
  setSessionEngine: (engineType: SessionEngineType) => Promise<void>
  setThinkingLevel: (level: ThinkingLevel) => Promise<void>
  setAcpModel: (modelValue: string) => Promise<void>
  forkSession: (upToMessageId?: string) => Promise<void>
  retryMessage: (assistantMessageId: string) => Promise<void>
  exportActiveSessionMarkdown: () => Promise<void>
  deleteSession: (sessionId: string) => Promise<void>
  switchModel: (providerId: string, modelId: string) => Promise<void>
  cyclePermissionMode: () => Promise<void>
  setPermissionMode: (mode: PermissionMode) => Promise<void>
  sendMessage: (
    text: string,
    attachments?: { files: string[]; images: ImageContentBlock[]; skills?: string[] },
    command?: string
  ) => Promise<boolean>
  abortActiveRun: () => Promise<void>
  respondApproval: (
    approvalId: string,
    decision: ApprovalDecision,
    customPrefix?: string
  ) => Promise<void>
  compactContext: () => Promise<boolean>
  undoFileChange: (snapshotId: string) => Promise<void>
  undoTurnChanges: (turnId: string) => Promise<void>
  refreshTasks: () => Promise<void>
  stopTask: (taskId: string) => Promise<void>
  refreshTools: () => Promise<void>
  refreshProviders: () => Promise<void>
  saveProvider: (input: ProviderInput) => Promise<ProviderConfig>
  deleteProvider: (providerId: string) => Promise<void>
  refreshMcpServers: () => Promise<void>
  saveMcpServer: (config: McpServerConfig) => Promise<McpServerState>
  deleteMcpServer: (serverId: string) => Promise<void>
  connectMcpServer: (serverId: string) => Promise<McpServerState>
  disconnectMcpServer: (serverId: string) => Promise<void>
  refreshAcpState: (engineType?: AcpEngineType) => Promise<void>
  checkAcpCli: (engineType?: AcpEngineType) => Promise<AcpConnectionState>
  connectAcp: (engineType?: AcpEngineType) => Promise<AcpConnectionState>
  disconnectAcp: (engineType?: AcpEngineType) => Promise<AcpConnectionState>
  launchAntigravityDesktop: () => Promise<{ ok: boolean; error?: string }>
  installOfficialAgyCli: (engineType?: AcpEngineType) => Promise<{ ok: boolean; output: string; state: AcpConnectionState }>
  openAcpUsageTerminal: (engineType?: AcpEngineType) => Promise<{ ok: boolean; error?: string }>
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  saveSearchKey: (engineId: string, apiKey: string) => Promise<void>
  refreshRulesAndSkills: () => Promise<void>
  toggleSkill: (skillId: string, enabled: boolean) => Promise<void>
  saveSkill: (input: SkillInput) => Promise<SkillItem>
  deleteSkill: (skillId: string) => Promise<void>
  openSkillsDir: (workspaceId?: string) => Promise<void>
  refreshMemories: () => Promise<void>
  saveMemory: (input: MemoryInput) => Promise<MemoryItem>
  deleteMemory: (id: string) => Promise<void>
  clearMemories: (scope?: MemoryScope) => Promise<void>
  runDiagnostics: (checkNetwork?: boolean) => Promise<DiagnosticsReport>
  openDataDir: () => Promise<void>
  refreshAgentPresets: () => Promise<void>
  saveAgentPreset: (input: AgentPresetInput) => Promise<AgentPreset>
  deleteAgentPreset: (id: string) => Promise<void>
  resetAgentPresets: () => Promise<void>
  saveVoiceKey: (apiKey: string) => Promise<void>
  refreshUsageAnalytics: (days?: 7 | 30 | 0) => Promise<UsageAnalytics>
  refreshQuota: (forceRefresh?: boolean) => Promise<QuotaSnapshot | null>
  clearUsageRecords: () => Promise<void>
  clearCommandLogs: () => void
  refreshScheduledTasks: () => Promise<void>
  saveScheduledTask: (input: ScheduledTaskInput) => Promise<ScheduledTask>
  deleteScheduledTask: (id: string) => Promise<void>
  runScheduledTaskNow: (id: string) => Promise<{ ok: boolean; sessionId?: string; error?: string }>
  closeSystemTab: (tab: SettingsTab) => void
  setSidebarGroupMode: (mode: 'project' | 'time') => void
  setChatViewMode: (mode: 'chat' | 'trace') => void
  setSidebarOpen: (open: boolean) => void
  setDrawerOpen: (open: boolean, tab?: DrawerTab) => void
  setDrawerTab: (tab: DrawerTab) => void
  setDrawerWidth: (width: number) => void
  openFilePreview: (relPath: string | null) => void
  openPreviewUrl: (url: string, title?: string) => void
  clearPreviewTarget: () => void
  openDiffSnapshot: (snapshotId: string | null) => void
  refreshWorkspaceFiles: () => Promise<void>
  runQuickCommand: (command: string) => Promise<void>
  stopQuickCommand: (runId: string) => Promise<void>
  fetchWebPreview: (url: string) => Promise<{ ok: boolean; error?: string }>
  removeWebPreview: (id: string) => void
  showToast: (message: string, durationMs?: number) => void
  setSettingsOpen: (open: boolean, tab?: SettingsTab) => void
  setSettingsTab: (tab: SettingsTab) => void
  setCmdkOpen: (open: boolean) => void
  queueComposerFileRef: (relPath: string | null) => void
  queueComposerText: (text: string | null) => void
  clearError: () => void
}
