import type { AcpConfigOption, AcpEngineType, AcpSlashCommand } from './acp'
import type { GoogleRpcError } from './errors'

export type PermissionMode = 'ask' | 'standard' | 'auto'

export type AgentStatus =
  | 'idle'
  | 'streaming'
  | 'awaiting_approval'
  | 'executing_tools'
  | 'error'
  | 'aborted'

export type ApprovalDecision = 'allow_once' | 'allow_prefix' | 'reject'

export interface ApprovalRequest {
  id: string
  sessionId: string
  turnId: string
  toolCallId: string
  toolName: string
  riskLevel: 'read' | 'write' | 'delete' | 'exec' | 'network'
  title: string
  detail: string
  command?: string
  commandPrefix?: string
  filePath?: string
  isOutsideWorkspace?: boolean
  cwd?: string
}

export interface FileChangeRecord {
  snapshotId: string
  sessionId: string
  turnId: string
  filePath: string
  relativePath: string
  operation: 'create' | 'edit' | 'delete'
  diff: string
  additions: number
  deletions: number
  undone: boolean
  createdAt: number
}

export interface WebPreviewRecord {
  id: string
  url: string
  domain: string
  title: string
  markdown: string
  fetchedVia: 'http' | 'electron-window'
  fetchedAt: number
}

export interface TaskPlanItem {
  id: string
  title: string
  status: 'pending' | 'in_progress' | 'done' | 'blocked'
  note?: string
}

export interface BackgroundTaskInfo {
  id: string
  command: string
  cwd: string
  pid?: number
  status: 'running' | 'stopped' | 'exited'
  exitCode?: number | null
  startedAt: number
  recentOutput: string
}

export type AgentStreamEvent =
  | { type: 'status_change'; sessionId: string; status: AgentStatus }
  | { type: 'thinking_delta'; sessionId: string; turnId: string; delta: string }
  | { type: 'text_delta'; sessionId: string; turnId: string; delta: string }
  | {
      type: 'tool_call_start'
      sessionId: string
      turnId: string
      toolCallId: string
      name: string
      input: Record<string, unknown>
    }
  | { type: 'approval_required'; request: ApprovalRequest }
  | {
      type: 'tool_output_delta'
      sessionId: string
      turnId: string
      toolCallId: string
      chunk: string
      replace?: boolean
    }
  | {
      type: 'tool_call_end'
      sessionId: string
      turnId: string
      toolCallId: string
      name: string
      output: string
      isError?: boolean
      durationMs: number
      metadata?: Record<string, unknown>
    }
  | { type: 'file_changed'; change: FileChangeRecord }
  | { type: 'web_preview'; sessionId: string; preview: WebPreviewRecord }
  | {
      type: 'usage_update'
      sessionId: string
      turnId: string
      inputTokens: number
      outputTokens: number
      estimatedTotalTokens: number
    }
  | { type: 'acp_config_options'; sessionId: string; engineType?: AcpEngineType; configOptions: AcpConfigOption[] }
  | { type: 'acp_available_commands'; sessionId: string; engineType?: AcpEngineType; commands: AcpSlashCommand[] }
  | { type: 'acp_context_usage'; sessionId: string; engineType?: AcpEngineType; used: number; size: number }
  | { type: 'task_plan_update'; sessionId: string; items: TaskPlanItem[] }
  | { type: 'session_title_updated'; sessionId: string; title: string }
  | { type: 'notice'; sessionId: string; message: string }
  | {
      type: 'turn_complete'
      sessionId: string
      turnId: string
      aborted?: boolean
      stepLimitReached?: boolean
    }
  | {
      type: 'error'
      sessionId: string
      turnId?: string
      message: string
      googleError?: GoogleRpcError
    }
