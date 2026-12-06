export type DiagnosticStatus = 'ok' | 'warn' | 'error'

export type DiagnosticActionType =
  | 'open_acp'
  | 'open_providers'
  | 'open_mcp'
  | 'open_search'
  | 'open_general'
  | 'open_data_dir'
  | 'connect_acp'

export interface DiagnosticCheckItem {
  id: string
  category: string
  title: string
  status: DiagnosticStatus
  summary: string
  detail?: string
  suggestion?: string
  actionLabel?: string
  actionType?: DiagnosticActionType
  durationMs?: number
}

export interface DiagnosticsReport {
  generatedAt: number
  appVersion: string
  platform: string
  arch: string
  electronVersion: string
  nodeVersion: string
  overallStatus: DiagnosticStatus
  summary: {
    ok: number
    warn: number
    error: number
  }
  checks: DiagnosticCheckItem[]
  markdownReport: string
}
