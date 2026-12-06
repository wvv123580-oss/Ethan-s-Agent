export type GoogleCanonicalStatus =
  | 'OK'
  | 'CANCELLED'
  | 'UNKNOWN'
  | 'INVALID_ARGUMENT'
  | 'DEADLINE_EXCEEDED'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'PERMISSION_DENIED'
  | 'RESOURCE_EXHAUSTED'
  | 'FAILED_PRECONDITION'
  | 'ABORTED'
  | 'OUT_OF_RANGE'
  | 'UNIMPLEMENTED'
  | 'INTERNAL'
  | 'UNAVAILABLE'
  | 'DATA_LOSS'
  | 'UNAUTHENTICATED'

export type GoogleErrorSource =
  | 'antigravity-acp'
  | 'codex-acp'
  | 'third-party-api'
  | 'mcp'
  | 'tool'
  | 'system'

export interface GoogleRpcError {
  code: number
  status: GoogleCanonicalStatus
  message: string
  source: GoogleErrorSource
  hint?: string
  rawMessage?: string
  details?: Record<string, unknown>
  timestamp: number
}
