import type { AcpRuntimeConfig, SessionEngineType, ThinkingLevel } from './acp'
import type { AgentStatus, FileChangeRecord, PermissionMode, TaskPlanItem } from './agent'
import type { NormalizedMessage, SearchEngineConfig } from './provider'
import type { VoiceSettings } from './voice'

export interface Workspace {
  id: string
  name: string
  rootPath: string | null // null => general chat mode without mounted directory
  createdAt: number
  lastOpenedAt: number
}

export interface SessionSummary {
  id: string
  workspaceId: string
  title: string
  titleLockedByUser?: boolean
  pinned?: boolean
  agentPresetId?: string
  engineType: SessionEngineType
  engineLocked: boolean
  providerId: string
  modelId: string
  thinkingLevel: ThinkingLevel
  acpSessionId?: string
  acpSessionNeedsHistory?: boolean
  permissionMode: PermissionMode
  status: AgentStatus
  estimatedTokens: number
  updatedAt: number
  createdAt: number
}

export interface SessionDetail extends SessionSummary {
  messages: NormalizedMessage[]
  changes: FileChangeRecord[]
  taskPlan?: TaskPlanItem[]
}

export interface FileSnapshot {
  id: string
  sessionId: string
  turnId: string
  filePath: string
  relativePath: string
  operation: 'create' | 'edit' | 'delete'
  existedBefore: boolean
  previousContent: string | null
  diff: string
  additions: number
  deletions: number
  undone: boolean
  createdAt: number
}

export interface RuleItem {
  id: string
  name: string
  sourcePath: string
  scope: 'workspace' | 'global'
  content: string
  enabled: boolean
}

export interface SkillItem {
  id: string
  slug?: string
  name: string
  description: string
  sourcePath: string
  scope: 'workspace' | 'global'
  content: string
  body?: string
  enabled: boolean
  editable?: boolean
}

export interface SkillInput {
  slug?: string
  name: string
  description: string
  content: string
}

export interface TerminalSettings {
  defaultTimeoutSec: number
  customEnv: Record<string, string>
  maxOutputChars: number
}

export interface AgentLoopSettings {
  autoCompactEnabled: boolean
  autoCompactThreshold: number // 0.5 ~ 0.92, default 0.78
  maxSteps: number // 15 ~ 60, default 35
}

export interface PromptEnhancerSettings {
  providerId?: string
  modelId?: string
  style?: 'balanced' | 'coding' | 'concise'
  customInstruction?: string
}

export interface AppSettings {
  theme?: 'light' | 'dark' | 'system'
  reducedTransparency: boolean
  language: 'zh' | 'en'
  defaultShell: 'powershell' | 'cmd' | 'bash'
  minimizeToTray: boolean
  memoryEnabled: boolean
  defaultPermissionMode: PermissionMode
  commandWhitelist: string[]
  searchEngines: SearchEngineConfig[]
  acp: AcpRuntimeConfig
  codexAcp?: AcpRuntimeConfig
  terminal: TerminalSettings
  voice: VoiceSettings
  agentLoop?: AgentLoopSettings
  promptEnhancer?: PromptEnhancerSettings
}

export interface WorkspaceFileEntry {
  name: string
  relativePath: string
  fullPath: string
  isDirectory: boolean
  children?: WorkspaceFileEntry[]
}

export interface SessionSearchHit {
  sessionId: string
  sessionTitle: string
  messageId: string
  role: 'user' | 'assistant'
  snippet: string
  createdAt: number
}
