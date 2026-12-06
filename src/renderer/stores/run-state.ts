import type { AgentStatus } from '../../shared/types/agent'
import type { GoogleRpcError } from '../../shared/types/errors'
import type { NormalizedMessage } from '../../shared/types/provider'
import type { SessionDetail } from '../../shared/types/workspace'
import type { AppStoreState, LiveStreamState } from './app-state'

export function isRunBusy(status: AgentStatus): boolean {
  return status === 'streaming' || status === 'executing_tools' || status === 'awaiting_approval'
}

export function startRun(
  state: AppStoreState,
  session: SessionDetail,
  stream: LiveStreamState,
  messages: NormalizedMessage[],
  lockEngine: boolean
): Partial<AppStoreState> {
  const { id } = session
  const engineLocked = lockEngine || session.engineLocked
  return {
    lastError: null,
    lastGoogleError: null,
    compactNotice: null,
    stepLimitReachedSessionId: state.stepLimitReachedSessionId === id ? null : state.stepLimitReachedSessionId,
    errorsBySession: { ...state.errorsBySession, [id]: null },
    agentStatusBySession: { ...state.agentStatusBySession, [id]: 'streaming' },
    liveStreamsBySession: { ...state.liveStreamsBySession, [id]: stream },
    pendingApprovalsBySession: { ...state.pendingApprovalsBySession, [id]: null },
    agentStatus: 'streaming',
    liveStream: stream,
    pendingApproval: null,
    activeSession: { ...session, engineLocked, messages },
    sessions: state.sessions.map((item) =>
      item.id === id ? { ...item, engineLocked, status: 'streaming' } : item
    )
  }
}

export function rejectRun(
  state: AppStoreState,
  session: SessionDetail,
  stream: LiveStreamState,
  error: unknown,
  fallback: string
): Partial<AppStoreState> {
  const { id } = session
  if (state.liveStreamsBySession[id] !== stream) return state
  const message = (error instanceof Error ? error.message : String(error)) || fallback
  const googleError: GoogleRpcError = {
    code: 500,
    status: 'INTERNAL',
    message,
    source: session.engineType ?? 'third-party-api',
    timestamp: Date.now()
  }
  const isActive = state.activeSession?.id === id
  return {
    liveStreamsBySession: { ...state.liveStreamsBySession, [id]: null },
    agentStatusBySession: { ...state.agentStatusBySession, [id]: 'error' },
    errorsBySession: { ...state.errorsBySession, [id]: { message, googleError } },
    sessions: state.sessions.map((item) =>
      item.id === id ? { ...item, status: 'error', engineLocked: session.engineLocked } : item
    ),
    activeSession: isActive ? { ...session, status: 'error' } : state.activeSession,
    liveStream: isActive ? null : state.liveStream,
    agentStatus: isActive ? 'error' : state.agentStatus,
    lastError: isActive ? message : state.lastError,
    lastGoogleError: isActive ? googleError : state.lastGoogleError
  }
}
