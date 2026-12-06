import type { SessionEngineType } from './acp'

export type ScheduledTaskStatus = 'idle' | 'running' | 'ok' | 'error'

export interface ScheduledTask {
  id: string
  name: string
  prompt: string
  intervalMinutes: number
  workspaceId: string
  engineType: SessionEngineType
  agentPresetId?: string
  enabled: boolean
  lastRunAt?: number
  nextRunAt?: number
  lastStatus?: ScheduledTaskStatus
  lastSessionId?: string
  lastError?: string
  createdAt: number
  updatedAt: number
}

export interface ScheduledTaskInput {
  id?: string
  name: string
  prompt: string
  intervalMinutes: number
  workspaceId?: string
  engineType?: SessionEngineType
  agentPresetId?: string
  enabled?: boolean
}
