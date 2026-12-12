import { forgetDraft, updateDraft } from './drafts'
import { create } from 'zustand';
import type { AcpEngineType, SessionEngineType, ThinkingLevel } from '../../shared/types/acp';
import type { AgentStatus, AgentStreamEvent, FileChangeRecord, PermissionMode } from '../../shared/types/agent';
import type { SessionDetail } from '../../shared/types/workspace';
import type { GoogleRpcError } from '../../shared/types/errors';
import type { NormalizedMessage } from '../../shared/types/provider';
import i18n from '../i18n';
import type { AppStoreState, LiveStreamState, CommandLogItem, DrawerTab, SettingsTab } from './app-state'
import { createInitialLiveStream } from './live-stream'
import { useDrawerTabs } from './drawer-tabs'
import { createStreamQueue } from './stream-queue'
import { isRunBusy, startRun, rejectRun } from './run-state'
import { createSettingsSlice } from './settings-slice'
export type { DrawerTab, SettingsTab, LiveToolItem, LiveThinkingSegment, LiveStreamState, CommandLogItem } from './app-state'

let selectSessionSeq = 0
let compactNoticeTimer: ReturnType<typeof setTimeout> | null = null
let toastNoticeTimer: ReturnType<typeof setTimeout> | null = null

const SESSION_CACHE_MAX = 12
const sessionDetailCache = new Map<string, SessionDetail>()

function rememberSessionDetail(detail: SessionDetail): void {
  sessionDetailCache.delete(detail.id)
  sessionDetailCache.set(detail.id, detail)
  if (sessionDetailCache.size > SESSION_CACHE_MAX) {
    const oldest = sessionDetailCache.keys().next().value
    if (oldest !== undefined) sessionDetailCache.delete(oldest)
  }
}

function isCommandToolName(name: string, input?: Record<string, unknown>): boolean {
  if (name === 'run_command') return true
  if (input && typeof input.command === 'string' && input.command.trim().length > 0) return true
  return /^(bash|shell|terminal|exec|run[\s_-]?command|powershell|cmd)/i.test(name)
}

export const useAppStore = create<AppStoreState>((set, get, store) => {
  const streamQueue = createStreamQueue(set)
  const requestedTurns = new Map<string, string>()
  let refreshSequence = 0
  let workspaceReadSequence = 0

  const refreshSessionWorkspace = (sessionId: string, workspaceId: string): void => {
    const readId = ++workspaceReadSequence
    const workspace = get().workspaces.find((item) => item.id === workspaceId)
    const isCurrent = (state: AppStoreState) => readId === workspaceReadSequence &&
      state.activeSession?.id === sessionId && state.activeWorkspaceId === workspaceId
    if (workspace?.rootPath) {
      void window.api.workspace.listFiles(workspaceId)
        .then((files) => set((state) => isCurrent(state) ? { workspaceFiles: files } : state))
        .catch(() => {})
    }
    void window.api.workspace.getRulesAndSkills(workspaceId)
      .then(({ rules, skills }) => set((state) => isCurrent(state) ? { rules, skills } : state))
      .catch(() => {})
  }

  return {
  primaryView: 'dashboard',
  focusedProjectId: null,
  openPrimaryView: (primaryView, projectId) => {
    selectSessionSeq++
    set((state) => ({ primaryView, settingsOpen: false, focusedProjectId: projectId ?? state.focusedProjectId }))
  },
  initialized: false,
  workspaces: [],
  activeWorkspaceId: 'ws-general',
  sessions: [],
  openTabIds: [],
  activeSession: null,
  providers: [],
  mcpServers: [],
  acpState: null,
  codexAcpState: null,
  registeredTools: [],
  settings: null,
  workspaceFiles: [],
  rules: [],
  skills: [],
  memories: [],
  agentPresets: [],
  scheduledTasks: [],
  usageAnalytics: null,
  usageDays: 7,
  quotaSnapshot: null,
  quotaLoading: false,
  diagnosticsReport: null,
  backgroundTasks: [],
  webPreviewsBySession: {},
  commandLogsBySession: {},
  webPreviews: [],
  commandLogs: [],

  liveStreamsBySession: {},
  agentStatusBySession: {},
  pendingApprovalsBySession: {},
  errorsBySession: {},
  agentStatus: 'idle',
  liveStream: null,
  pendingApproval: null,
  lastError: null,
  lastGoogleError: null,
  compactNotice: null,
  toastNotice: null,
  stepLimitReachedSessionId: null,

  sidebarOpen: true,
  sidebarGroupMode: 'project',
  chatViewMode: 'chat',
  drawerOpen: false,
  drawerTab: 'files',
  drawerWidth: 392,
  selectedFilePreviewPath: null,
  selectedDiffSnapshotId: null,
  previewTarget: null,
  settingsOpen: false,
  settingsTab: 'acp',
  openSystemTabs: [],
  cmdkOpen: false,
  pendingJumpMessageId: null,
  scrollToBottomNonce: 0,
  workspaceChangeRevision: 0,

  bootstrap: async () => {
    // Phase 1 (Critical First-Paint Path): only fast in-memory store reads — zero subprocess or disk walks
    const [
      workspaces,
      providers,
      settings,
      sessions,
      agentPresets,
      initialAcpState,
      initialCodexAcpState
    ] = await Promise.all([
      window.api.workspace.list(),
      window.api.provider.list(),
      window.api.settings.get(),
      window.api.session.list(),
      window.api.agents.list(),
      window.api.acp.status('antigravity-acp'),
      window.api.acp.status('codex-acp')
    ])
    void i18n.changeLanguage(settings.language)

    const firstSess = sessions[0]
    const activeSession = firstSess ? await window.api.session.get(firstSess.id) : null
    const activeWorkspaceId = activeSession?.workspaceId ?? 'ws-general'
    const activeWs = workspaces.find((w) => w.id === activeWorkspaceId)
    const initialTabs = sessions.slice(0, 4).map((s) => s.id)
    if (activeSession && !initialTabs.includes(activeSession.id)) {
      initialTabs.unshift(activeSession.id)
    }

    // Unlock first paint immediately so the Session page opens instantaneously after restart
    set({
      initialized: true,
      workspaces,
      activeWorkspaceId,
      sessions,
      openTabIds: initialTabs,
      activeSession,
      providers,
      acpState: initialAcpState,
      codexAcpState: initialCodexAcpState,
      settings,
      agentPresets,
      drawerOpen: false,
      drawerTab: 'files'
    })

    // Phase 2 (Non-blocking Background Hydration): workspace files, rules/skills, secondary panels, ACP discovery & quota
    void (async () => {
      try {
        const [workspaceFiles, rs] = activeWs?.rootPath
          ? await Promise.all([
              window.api.workspace.listFiles(activeWorkspaceId),
              window.api.workspace.getRulesAndSkills(activeWorkspaceId)
            ])
          : [[], await window.api.workspace.getRulesAndSkills(activeWorkspaceId)]
        if (get().activeWorkspaceId === activeWorkspaceId) {
          set({ workspaceFiles, rules: rs.rules, skills: rs.skills })
        }
      } catch {
        // non-fatal
      }
    })()

    void Promise.allSettled([
      window.api.mcp.list(),
      window.api.tools.list(),
      window.api.task.list(),
      window.api.memory.list(),
      window.api.usage.analytics(7),
      window.api.schedules.list()
    ])
      .then(([mcpServers, registeredTools, tasks, memories, usageAnalytics, scheduledTasks]) => {
        set({
          ...(mcpServers.status === 'fulfilled' ? { mcpServers: mcpServers.value } : {}),
          ...(registeredTools.status === 'fulfilled' ? { registeredTools: registeredTools.value } : {}),
          ...(tasks.status === 'fulfilled' ? { backgroundTasks: tasks.value } : {}),
          ...(memories.status === 'fulfilled' ? { memories: memories.value } : {}),
          ...(usageAnalytics.status === 'fulfilled' ? { usageAnalytics: usageAnalytics.value } : {}),
          ...(scheduledTasks.status === 'fulfilled' ? { scheduledTasks: scheduledTasks.value } : {})
        })
      })
      .catch(() => {})

    // Smart zero-config ACP discovery & auto-connect in background without blocking first render
    const hydrateAcp = async (engineType: 'antigravity-acp' | 'codex-acp'): Promise<void> => {
      try {
        const checked = await window.api.acp.check(engineType)
        set(engineType === 'codex-acp' ? { codexAcpState: checked } : { acpState: checked })
        if (checked.cliDetected && checked.status === 'disconnected') {
          const connectedState = await window.api.acp.connect(activeWorkspaceId, engineType)
          set(engineType === 'codex-acp' ? { codexAcpState: connectedState } : { acpState: connectedState })
        }
      } catch {
        // non-fatal
      }
    }
    void hydrateAcp('antigravity-acp')
    void hydrateAcp('codex-acp')

    // Fetch initial quota snapshot silently in background
    void window.api.usage
      .quota(false)
      .then((quotaSnapshot) => {
        set({ quotaSnapshot })
      })
      .catch(() => {})
  },

  handleStreamEvent: (event: AgentStreamEvent) => {
    if ('sessionId' in event && 'turnId' in event && event.turnId) {
      const expected = requestedTurns.get(event.sessionId)
      if (expected && event.turnId !== expected) return
      if (event.type === 'turn_complete') requestedTurns.delete(event.sessionId)
    }
    if (event.type === 'thinking_delta' || event.type === 'text_delta') {
      streamQueue.enqueue(event)
      return
    }

    if (event.type === 'status_change') {
      set((s) => {
        const nextStatusMap = { ...s.agentStatusBySession, [event.sessionId]: event.status }
        const isActive = s.activeSession?.id === event.sessionId
        return {
          agentStatusBySession: nextStatusMap,
          agentStatus: isActive ? event.status : s.agentStatus,
          sessions: s.sessions.map((sess) =>
            sess.id === event.sessionId ? { ...sess, status: event.status } : sess
          )
        }
      })
      return
    }

    if (event.type === 'error') {
      streamQueue.flush(event.sessionId)
      set((s) => {
        const targetSess = s.sessions.find((x) => x.id === event.sessionId)
        const gErr: GoogleRpcError = event.googleError ?? {
          code: 500,
          status: 'INTERNAL',
          message: event.message,
          source:
            targetSess?.engineType === 'codex-acp'
              ? 'codex-acp'
              : targetSess?.engineType === 'antigravity-acp'
                ? 'antigravity-acp'
                : 'third-party-api',
          timestamp: Date.now()
        }
        const isActive = s.activeSession?.id === event.sessionId
        return {
          errorsBySession: {
            ...s.errorsBySession,
            [event.sessionId]: { message: event.message, googleError: gErr }
          },
          agentStatusBySession: { ...s.agentStatusBySession, [event.sessionId]: 'error' },
          sessions: s.sessions.map((sess) =>
            sess.id === event.sessionId ? { ...sess, status: 'error' } : sess
          ),
          lastError: isActive ? event.message : s.lastError,
          lastGoogleError: isActive ? gErr : s.lastGoogleError,
          agentStatus: isActive ? 'error' : s.agentStatus
        }
      })
      return
    }

    if (event.type === 'acp_config_options') {
      const isCodex = event.engineType === 'codex-acp'
      set((s) =>
        isCodex
          ? {
              codexAcpState: s.codexAcpState
                ? { ...s.codexAcpState, configOptions: event.configOptions, updatedAt: Date.now() }
                : s.codexAcpState
            }
          : {
              acpState: s.acpState
                ? { ...s.acpState, configOptions: event.configOptions, updatedAt: Date.now() }
                : s.acpState
            }
      )
      return
    }

    if (event.type === 'acp_available_commands') {
      const isCodex = event.engineType === 'codex-acp'
      set((s) =>
        isCodex
          ? {
              codexAcpState: s.codexAcpState
                ? { ...s.codexAcpState, availableCommands: event.commands, updatedAt: Date.now() }
                : s.codexAcpState
            }
          : {
              acpState: s.acpState
                ? { ...s.acpState, availableCommands: event.commands, updatedAt: Date.now() }
                : s.acpState
            }
      )
      return
    }

    if (event.type === 'acp_context_usage') {
      const now = Date.now()
      const isCodex = event.engineType === 'codex-acp'
      set((s) => ({
        ...(isCodex
          ? {
              codexAcpState: s.codexAcpState
                ? {
                    ...s.codexAcpState,
                    contextUsage: { used: event.used, size: event.size, updatedAt: now },
                    updatedAt: now
                  }
                : s.codexAcpState
            }
          : {
              acpState: s.acpState
                ? {
                    ...s.acpState,
                    contextUsage: { used: event.used, size: event.size, updatedAt: now },
                    updatedAt: now
                  }
                : s.acpState
            }),
        activeSession:
          s.activeSession && s.activeSession.id === event.sessionId
            ? { ...s.activeSession, estimatedTokens: event.used }
            : s.activeSession
      }))
      return
    }

    if (event.type === 'approval_required') {
      const sid = event.request.sessionId
      streamQueue.flush(sid)
      set((s) => {
        const isActive = s.activeSession?.id === sid
        return {
          pendingApprovalsBySession: { ...s.pendingApprovalsBySession, [sid]: event.request },
          pendingApproval: isActive ? event.request : s.pendingApproval
        }
      })
      return
    }

    if (event.type === 'file_changed') {
      const change: FileChangeRecord = event.change
      set((s) => {
        if (!s.activeSession || s.activeSession.id !== change.sessionId) {
          return { workspaceChangeRevision: s.workspaceChangeRevision + 1 }
        }
        return {
          workspaceChangeRevision: s.workspaceChangeRevision + 1,
          selectedDiffSnapshotId: change.snapshotId,
          activeSession: {
            ...s.activeSession,
            changes: [...s.activeSession.changes, change]
          }
        }
      })
      return
    }

    if (event.type === 'tool_call_start') {
      streamQueue.flush(event.sessionId)
      const now = Date.now()
      set((s) => {
        const prev = s.liveStreamsBySession[event.sessionId]
        const base: LiveStreamState =
          prev && (prev.turnId === event.turnId || prev.turnId === 'pending')
            ? { ...prev, turnId: event.turnId }
            : createInitialLiveStream(event.turnId, now)

        // Close any active thinking segment when tool execution starts
        const closedSegments =
          base.thinkingSegments.length > 0 && !base.thinkingSegments[base.thinkingSegments.length - 1].endedAt
            ? [
                ...base.thinkingSegments.slice(0, -1),
                { ...base.thinkingSegments[base.thinkingSegments.length - 1], endedAt: now }
              ]
            : base.thinkingSegments

        const firstTokenAt = base.firstTokenAt ?? now
        const ttftMs = base.ttftMs ?? Math.max(0, firstTokenAt - base.startedAt)

        const updated: LiveStreamState = {
          ...base,
          firstTokenAt,
          ttftMs,
          thinkingSegments: closedSegments,
          tools: [
            ...base.tools,
            {
              toolCallId: event.toolCallId,
              name: event.name,
              input: event.input,
              status: 'running',
              output: ''
            }
          ],
          orderedItems: [
            ...(base.orderedItems ?? []),
            { type: 'tool', toolCallId: event.toolCallId }
          ]
        }
        const isActive = s.activeSession?.id === event.sessionId
        return {
          liveStreamsBySession: { ...s.liveStreamsBySession, [event.sessionId]: updated },
          liveStream: isActive ? updated : s.liveStream
        }
      })
    } else if (event.type === 'tool_output_delta') {
      set((s) => {
        const current = s.liveStreamsBySession[event.sessionId]
        if (!current) return s
        const updated: LiveStreamState = {
          ...current,
          tools: current.tools.map((t) =>
            t.toolCallId === event.toolCallId
              ? { ...t, output: event.replace ? event.chunk : t.output + event.chunk }
              : t
          )
        }
        const isActive = s.activeSession?.id === event.sessionId
        return {
          liveStreamsBySession: { ...s.liveStreamsBySession, [event.sessionId]: updated },
          liveStream: isActive ? updated : s.liveStream
        }
      })
    } else if (event.type === 'tool_call_end') {
      streamQueue.flush(event.sessionId)
      set((s) => {
        const current = s.liveStreamsBySession[event.sessionId]
        const matchedTool = current?.tools.find((t) => t.toolCallId === event.toolCallId)
        const nextTools = (current?.tools ?? []).map((t) =>
          t.toolCallId === event.toolCallId
            ? {
                ...t,
                status: event.isError ? ('error' as const) : ('done' as const),
                output: event.output,
                durationMs: event.durationMs,
                metadata: event.metadata
              }
            : t
        )
        const isCmd = isCommandToolName(event.name, matchedTool?.input)
        const prevSessionLogs = s.commandLogsBySession[event.sessionId] ?? []
        const nextSessionLogs = isCmd
          ? [
              {
                id: event.toolCallId,
                command: String(
                  matchedTool?.input.command ??
                    matchedTool?.input.cmd ??
                    matchedTool?.input.CommandLine ??
                    event.name
                ),
                output: event.output,
                isError: event.isError,
                durationMs: event.durationMs,
                createdAt: Date.now()
              },
              ...prevSessionLogs.filter((l) => l.id !== event.toolCallId)
            ].slice(0, 40)
          : prevSessionLogs
        const updated = current ? { ...current, tools: nextTools } : null
        const isActive = s.activeSession?.id === event.sessionId
        return {
          commandLogsBySession: isCmd
            ? { ...s.commandLogsBySession, [event.sessionId]: nextSessionLogs }
            : s.commandLogsBySession,
          commandLogs: isActive ? nextSessionLogs : s.commandLogs,
          liveStreamsBySession: { ...s.liveStreamsBySession, [event.sessionId]: updated },
          liveStream: isActive ? updated : s.liveStream
        }
      })
      if (event.name === 'run_command') {
        void get().refreshTasks()
      }
    } else if (event.type === 'web_preview') {
      set((s) => {
        const prev = s.webPreviewsBySession[event.sessionId] ?? []
        const nextList = [
          event.preview,
          ...prev.filter((p) => p.url !== event.preview.url)
        ].slice(0, 20)
        const isActive = s.activeSession?.id === event.sessionId
        return {
          webPreviewsBySession: { ...s.webPreviewsBySession, [event.sessionId]: nextList },
          webPreviews: isActive ? nextList : s.webPreviews
        }
      })
    } else if (event.type === 'usage_update') {
      set((s) => {
        if (!s.activeSession || s.activeSession.id !== event.sessionId) return s
        return {
          activeSession: {
            ...s.activeSession,
            estimatedTokens: event.estimatedTotalTokens
          }
        }
      })
    } else if (event.type === 'task_plan_update') {
      set((s) => {
        if (!s.activeSession || s.activeSession.id !== event.sessionId) return s
        return {
          activeSession: {
            ...s.activeSession,
            taskPlan: event.items
          }
        }
      })
    } else if (event.type === 'session_title_updated') {
      set((s) => ({
        sessions: s.sessions.map((sess) =>
          sess.id === event.sessionId ? { ...sess, title: event.title } : sess
        ),
        activeSession:
          s.activeSession && s.activeSession.id === event.sessionId
            ? { ...s.activeSession, title: event.title }
            : s.activeSession
      }))
    } else if (event.type === 'notice') {
      if (get().activeSession?.id !== event.sessionId) return
      get().showToast(event.message, 4000)
    } else if (event.type === 'turn_complete') {
      streamQueue.flush(event.sessionId)
      const completedLiveRef = get().liveStreamsBySession[event.sessionId] ?? null
      if (completedLiveRef && completedLiveRef.turnId !== 'pending' &&
          completedLiveRef.turnId !== event.turnId && !event.turnId.startsWith('err_')) return
      set((s) => {
        const isActive = s.activeSession?.id === event.sessionId
        const hasError =
          s.agentStatusBySession[event.sessionId] === 'error' ||
          Boolean(s.errorsBySession[event.sessionId])
        const finalStatus: AgentStatus = event.aborted
          ? 'aborted'
          : hasError
            ? 'error'
            : 'idle'
        return {
          // Keep liveStream visible until freshSession is fetched so rendered output never vanishes mid-handoff
          pendingApprovalsBySession: { ...s.pendingApprovalsBySession, [event.sessionId]: null },
          agentStatusBySession: { ...s.agentStatusBySession, [event.sessionId]: finalStatus },
          sessions: s.sessions.map((sess) =>
            sess.id === event.sessionId ? { ...sess, status: finalStatus } : sess
          ),
          pendingApproval: isActive ? null : s.pendingApproval,
          agentStatus: isActive ? finalStatus : s.agentStatus,
          stepLimitReachedSessionId: event.stepLimitReached
            ? event.sessionId
            : s.stepLimitReachedSessionId === event.sessionId
              ? null
              : s.stepLimitReachedSessionId
        }
      })

      void window.api.session.get(event.sessionId).then((freshSession) => {
        if (!freshSession) return
        set((s) => {
          if ((s.liveStreamsBySession[event.sessionId] ?? null) !== completedLiveRef) return s
          const isActive = s.activeSession?.id === event.sessionId
          return {
            liveStreamsBySession: { ...s.liveStreamsBySession, [event.sessionId]: null },
            liveStream: isActive ? null : s.liveStream,
            activeSession: isActive ? freshSession : s.activeSession
          }
        })
      }).catch(() => {
        // Keep the streamed answer visible if the persisted copy cannot be read.
      })

      const refreshId = ++refreshSequence
      const workspaceId = get().activeSession?.id === event.sessionId ? get().activeWorkspaceId : null
      const usageDays = get().usageDays
      void Promise.all([
        window.api.session.list(),
        workspaceId !== null
          ? window.api.workspace.listFiles(workspaceId)
          : Promise.resolve(null),
        window.api.provider.list(),
        window.api.acp.status('antigravity-acp'),
        window.api.acp.status('codex-acp'),
        window.api.memory.list(),
        window.api.usage.analytics(usageDays)
      ])
        .then(([freshList, wsFiles, providers, acpState, codexAcpState, memories, usageAnalytics]) => {
          set((s) => {
            if (refreshId !== refreshSequence) return s
            const stillViewing = s.activeSession?.id === event.sessionId && s.activeWorkspaceId === workspaceId
            return {
              sessions: freshList.map((session) => ({
                ...session,
                status: s.agentStatusBySession[session.id] ?? session.status
              })),
              workspaceFiles: stillViewing && wsFiles !== null ? wsFiles : s.workspaceFiles,
              providers,
              acpState,
              codexAcpState,
              memories,
              usageAnalytics: s.usageDays === usageDays ? usageAnalytics : s.usageAnalytics
            }
          })
        })
        .catch(() => {})

      void window.api.usage
        .quota(false)
        .then((quotaSnapshot) => {
          set({ quotaSnapshot })
        })
        .catch(() => {})
    }
  },

  setActiveSessionWorkspace: async (workspaceId: string) => {
    const active = get().activeSession
    if (!active) return
    const updated = await window.api.session.update(active.id, { workspaceId })
    const workspaces = await window.api.workspace.list()
    const ws = workspaces.find((w) => w.id === workspaceId)
    const [files, rs] = await Promise.all([
      ws?.rootPath ? window.api.workspace.listFiles(workspaceId) : Promise.resolve([]),
      window.api.workspace.getRulesAndSkills(workspaceId)
    ])
    set((s) => {
      const stillActive = s.activeSession?.id === updated.id
      return {
        workspaces,
        activeWorkspaceId: stillActive ? workspaceId : s.activeWorkspaceId,
        activeSession: stillActive ? { ...s.activeSession!, ...updated } : s.activeSession,
        sessions: s.sessions.map((item) => (item.id === updated.id ? updated : item)),
        workspaceFiles: stillActive ? files : s.workspaceFiles,
        rules: stillActive ? rs.rules : s.rules,
        skills: stillActive ? rs.skills : s.skills
      }
    })
    get().showToast(
      ws?.rootPath ? `当前对话已绑定文件夹：${ws.name}` : '已取消当前对话的文件夹绑定',
      3000
    )
  },

  bindFolderToActiveSession: async () => {
    const active = get().activeSession
    if (!active) return
    const dir = await window.api.workspace.pickDirectory()
    if (!dir || get().activeSession?.id !== active.id) return
    const name = dir.split(/[\\/]/).filter(Boolean).pop() || dir
    const ws = await window.api.workspace.create(name, dir)
    if (get().activeSession?.id !== active.id) return
    await get().setActiveSessionWorkspace(ws.id)
  },

  unbindActiveSessionWorkspace: async () => {
    await get().setActiveSessionWorkspace('ws-general')
  },

  selectSession: async (sessionId: string) => {
    const reqSeq = ++selectSessionSeq
    const currentState = get()
    if (currentState.activeSession) {
      rememberSessionDetail(currentState.activeSession)
    }

    const applySessionDetail = (detail: SessionDetail): void => {
      rememberSessionDetail(detail)
      const prevTabs = get().openTabIds
      const nextTabs = prevTabs.includes(sessionId) ? prevTabs : [...prevTabs, sessionId].slice(-8)
      set((s) => {
        const targetStatus = s.agentStatusBySession[sessionId] ?? detail.status ?? 'idle'
        const cachedStream = s.liveStreamsBySession[sessionId] ?? null
        const alreadyPersisted = cachedStream && !isRunBusy(targetStatus) &&
          detail.messages.some((message) => message.role === 'assistant' && message.turnId === cachedStream.turnId)
        const targetStream = alreadyPersisted ? null : cachedStream
        const targetApproval = s.pendingApprovalsBySession[sessionId] ?? null
        const targetErr = s.errorsBySession[sessionId] ?? null
        return {
          activeWorkspaceId: detail.workspaceId,
          openTabIds: nextTabs,
          activeSession: detail,
          workspaceFiles: s.activeWorkspaceId === detail.workspaceId ? s.workspaceFiles : [],
          rules: s.activeWorkspaceId === detail.workspaceId ? s.rules : [],
          skills: s.activeWorkspaceId === detail.workspaceId ? s.skills : [],
          liveStreamsBySession: alreadyPersisted
            ? { ...s.liveStreamsBySession, [sessionId]: null }
            : s.liveStreamsBySession,
          liveStream: targetStream,
          agentStatus: targetStatus,
          pendingApproval: targetApproval,
          commandLogs: s.commandLogsBySession[sessionId] ?? [],
          webPreviews: s.webPreviewsBySession[sessionId] ?? [],
          selectedFilePreviewPath: null,
          selectedDiffSnapshotId: null,
          previewTarget: null,
          settingsOpen: false,
          primaryView: 'sessions',
          lastError: targetErr?.message ?? null,
          lastGoogleError: targetErr?.googleError ?? null
        }
      })
    }

    // Instant 0ms switch when session is in LRU cache; revalidate silently in background
    const cached = sessionDetailCache.get(sessionId)
    if (cached) {
      applySessionDetail(cached)
      const deferRefresh = (): void => {
        if (reqSeq === selectSessionSeq) {
          refreshSessionWorkspace(sessionId, cached.workspaceId)
        }
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(deferRefresh)
      } else {
        setTimeout(deferRefresh, 0)
      }
      void window.api.session.get(sessionId).then((fresh) => {
        if (!fresh || reqSeq !== selectSessionSeq) return
        rememberSessionDetail(fresh)
        const changed =
          fresh.updatedAt !== cached.updatedAt ||
          fresh.messages.length !== cached.messages.length ||
          fresh.changes.length !== cached.changes.length ||
          fresh.title !== cached.title
        if (changed) {
          applySessionDetail(fresh)
        }
      })
      return
    }

    // Cold session: still yield cleanly after IPC fetch and defer workspace scan off the first paint frame
    const detail = await window.api.session.get(sessionId)
    if (!detail || reqSeq !== selectSessionSeq) return
    applySessionDetail(detail)
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (reqSeq === selectSessionSeq) {
          refreshSessionWorkspace(sessionId, detail.workspaceId)
        }
      })
    } else {
      refreshSessionWorkspace(sessionId, detail.workspaceId)
    }
  },

  closeSessionTab: (sessionId: string) => {
    const state = get()
    const remaining = state.openTabIds.filter((id) => id !== sessionId)
    if (remaining.length === 0) return
    set({ openTabIds: remaining })
    if (state.activeSession?.id === sessionId) {
      const nextId = remaining[remaining.length - 1]
      void get().selectSession(nextId)
    }
  },

  createNewSession: async (
    engineType?: SessionEngineType,
    workspaceId?: string,
    agentPresetId?: string
  ) => {
    const reqSeq = ++selectSessionSeq
    const state = get()
    const hasConfiguredApi = state.providers.some(
      (p) => p.enabled && p.models.length > 0 && (p.hasApiKey || !p.requiresApiKey)
    )
    const smartDefault: SessionEngineType =
      engineType ??
      (state.acpState?.cliDetected || state.acpState?.discovery?.desktop.detected
        ? 'antigravity-acp'
        : hasConfiguredApi
          ? 'third-party-api'
          : 'antigravity-acp')
    // Each new conversation starts independently (defaults to pure chat unless explicitly bound)
    const targetWorkspaceId = workspaceId ?? 'ws-general'
    const targetPresetId = agentPresetId ?? 'agent-general'
    const preset = state.agentPresets.find((a) => a.id === targetPresetId)
    const created = await window.api.session.create({
      workspaceId: targetWorkspaceId,
      engineType: smartDefault,
      agentPresetId: targetPresetId,
      permissionMode: preset?.recommendedPermissionMode
    })
    const sessions = [created, ...get().sessions.filter((session) => session.id !== created.id)]
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt)
    if (reqSeq !== selectSessionSeq) {
      set({ sessions })
      return
    }
    const nextTabs = [...get().openTabIds.filter((id) => id !== created.id), created.id].slice(-8)
    set({
      sessions,
      openTabIds: nextTabs,
      activeWorkspaceId: targetWorkspaceId,
      activeSession: created,
      workspaceFiles: state.activeWorkspaceId === targetWorkspaceId ? state.workspaceFiles : [],
      rules: state.activeWorkspaceId === targetWorkspaceId ? state.rules : [],
      skills: state.activeWorkspaceId === targetWorkspaceId ? state.skills : [],
      liveStream: null,
      agentStatus: 'idle',
      pendingApproval: null,
      commandLogs: [],
      webPreviews: [],
      selectedFilePreviewPath: null,
      selectedDiffSnapshotId: null,
      settingsOpen: false,
      primaryView: 'sessions',
      lastError: null,
      lastGoogleError: null
    })
    refreshSessionWorkspace(created.id, targetWorkspaceId)
  },

  setSessionEngine: async (engineType: SessionEngineType) => {
    const active = get().activeSession
    if (!active) return
    const res = await window.api.session.setEngine(active.id, engineType)
    if (!res.ok) {
      if (res.error) {
        set({ lastError: res.error.message, lastGoogleError: res.error })
      }
      return
    }
    if (res.session) {
      const updatedSession = res.session
      set((s) => ({
        activeSession:
          s.activeSession?.id === updatedSession.id
            ? { ...s.activeSession, ...updatedSession }
            : s.activeSession,
        sessions: s.sessions.map((item) => (item.id === updatedSession.id ? updatedSession : item)),
        lastError: null,
        lastGoogleError: null
      }))
    }
  },

  setThinkingLevel: async (level: ThinkingLevel) => {
    const active = get().activeSession
    if (!active) return
    if (active.engineType === 'antigravity-acp' || active.engineType === 'codex-acp') {
      const targetEngine: AcpEngineType = active.engineType
      const currentAcpState = targetEngine === 'codex-acp' ? get().codexAcpState : get().acpState
      const thoughtOpt = currentAcpState?.configOptions.find(
        (o) =>
          o.category === 'thought_level' ||
          o.id === 'thought_level' ||
          o.id === 'reasoning_effort' ||
          o.id === 'effort'
      )
      const updated = await window.api.session.update(active.id, { thinkingLevel: level })
      set((s) => ({
        activeSession:
          s.activeSession?.id === updated.id
            ? { ...s.activeSession, ...updated }
            : s.activeSession,
        sessions: s.sessions.map((item) => (item.id === updated.id ? updated : item))
      }))
      if (thoughtOpt && level !== 'auto') {
        const res = await window.api.acp.setConfigOption(active.id, thoughtOpt.id, level, targetEngine)
        if (res.state) {
          set(targetEngine === 'codex-acp' ? { codexAcpState: res.state } : { acpState: res.state })
        }
        if (!res.ok && res.error) set({ lastError: res.error.message, lastGoogleError: res.error })
      }
      return
    }
    const updated = await window.api.session.update(active.id, { thinkingLevel: level })
    set((s) => ({
      activeSession:
        s.activeSession?.id === updated.id
          ? { ...s.activeSession, ...updated }
          : s.activeSession,
      sessions: s.sessions.map((item) => (item.id === updated.id ? updated : item))
    }))
  },

  setAcpModel: async (modelValue: string) => {
    const active = get().activeSession
    if (!active) return
    const targetEngine: AcpEngineType =
      active.engineType === 'codex-acp' ? 'codex-acp' : 'antigravity-acp'
    const currentAcpState = targetEngine === 'codex-acp' ? get().codexAcpState : get().acpState
    const updated = await window.api.session.update(active.id, { modelId: modelValue })
    set((s) => ({
      activeSession:
        s.activeSession?.id === updated.id
          ? { ...s.activeSession, ...updated }
          : s.activeSession,
      sessions: s.sessions.map((item) => (item.id === updated.id ? updated : item))
    }))
    const modelOpt = currentAcpState?.configOptions.find(
      (o) => o.category === 'model' || o.id === 'model'
    )
    if (modelOpt) {
      const res = await window.api.acp.setConfigOption(active.id, modelOpt.id, modelValue, targetEngine)
      if (res.state) {
        set(targetEngine === 'codex-acp' ? { codexAcpState: res.state } : { acpState: res.state })
      }
      if (!res.ok && res.error) set({ lastError: res.error.message, lastGoogleError: res.error })
    }
  },

  forkSession: async (upToMessageId?: string) => {
    const active = get().activeSession
    if (!active) return
    const forked = await window.api.session.fork(active.id, upToMessageId)
    if (!forked) return
    const sessions = await window.api.session.list()
    const nextTabs = [...get().openTabIds, forked.id].slice(-8)
    set({
      sessions,
      openTabIds: nextTabs,
      activeSession: forked,
      agentStatus: 'idle',
      liveStream: null,
      pendingApproval: null,
      commandLogs: [],
      webPreviews: [],
      selectedFilePreviewPath: null,
      selectedDiffSnapshotId: null,
      settingsOpen: false,
      primaryView: 'sessions',
      lastError: null,
      lastGoogleError: null
    })
    get().showToast(`已创建会话分支：${forked.title}`, 3500)
  },

  retryMessage: async (assistantMessageId: string) => {
    const active = get().activeSession
    if (!active || isRunBusy(get().agentStatus)) return
    const idx = assistantMessageId
      ? active.messages.findIndex((m) => m.id === assistantMessageId)
      : -1
    const turnId = crypto.randomUUID()
    const initialStream = createInitialLiveStream(turnId, Date.now())
    requestedTurns.set(active.id, turnId)
    set((s) => startRun(s, active, initialStream, idx >= 0 ? active.messages.slice(0, idx) : active.messages, false))
    try {
      await window.api.chat.retry(active.id, assistantMessageId, turnId)
    } catch (err) {
      if (requestedTurns.get(active.id) === turnId) requestedTurns.delete(active.id)
      set((s) => rejectRun(s, active, initialStream, err, '重新生成失败，请检查模型配置或网络连接'))
    }
  },

  exportActiveSessionMarkdown: async () => {
    const active = get().activeSession
    if (!active) return
    const res = await window.api.session.exportMarkdown(active.id)
    if (res.ok && res.filePath) {
      const fileName = res.filePath.split(/[\\/]/).pop() || res.filePath
      get().showToast(`已导出对话至 ${fileName}`, 3800)
    }
  },

  deleteSession: async (sessionId: string) => {
    streamQueue.discard(sessionId)
    requestedTurns.delete(sessionId)
    sessionDetailCache.delete(sessionId)
    forgetDraft(sessionId)
    await window.api.session.delete(sessionId)
    const sessions = await window.api.session.list()
    const remainingTabs = get().openTabIds.filter((id) => id !== sessionId)
    const current = get().activeSession
    set((s) => ({
      stepLimitReachedSessionId:
        s.stepLimitReachedSessionId === sessionId ? null : s.stepLimitReachedSessionId
    }))
    if (current?.id === sessionId) {
      const next = sessions[0]
      if (next) {
        const nextTabs = remainingTabs.includes(next.id) ? remainingTabs : [...remainingTabs, next.id]
        set({ sessions, openTabIds: nextTabs })
        await get().selectSession(next.id)
      } else {
        set({ sessions, openTabIds: [] })
        await get().createNewSession()
      }
    } else {
      set({ sessions, openTabIds: remainingTabs })
    }
  },

  switchModel: async (providerId: string, modelId: string) => {
    const active = get().activeSession
    if (!active) return
    const updated = await window.api.session.update(active.id, { providerId, modelId })
    set((s) => ({
      activeSession:
        s.activeSession?.id === updated.id
          ? { ...s.activeSession, ...updated }
          : s.activeSession,
      sessions: s.sessions.map((item) => (item.id === updated.id ? updated : item))
    }))
  },

  cyclePermissionMode: async () => {
    const active = get().activeSession
    if (!active) return
    const order: PermissionMode[] = ['ask', 'standard', 'auto']
    const next = order[(order.indexOf(active.permissionMode) + 1) % order.length]
    await get().setPermissionMode(next)
  },

  setPermissionMode: async (mode: PermissionMode) => {
    const active = get().activeSession
    if (!active) return
    const updated = await window.api.session.update(active.id, { permissionMode: mode })
    set((s) => ({
      activeSession:
        s.activeSession?.id === updated.id
          ? { ...s.activeSession, ...updated }
          : s.activeSession,
      sessions: s.sessions.map((item) => (item.id === updated.id ? updated : item))
    }))
  },

  sendMessage: async (text, attachments, command) => {
    const active = get().activeSession
    if (!active || isRunBusy(get().agentStatus)) return false
    const skillNames = (attachments?.skills ?? [])
      .map((id) => get().skills.find((s) => s.id === id)?.name)
      .filter((n): n is string => Boolean(n))
    const skillPrefix = skillNames.length > 0 ? `[使用技能: ${skillNames.join('、')}]\n\n` : ''
    const displayText = `${command?command+'\n':''}${skillPrefix}${text}`.trim()
    const turnId = crypto.randomUUID()
    const optimisticMsg: NormalizedMessage = {
      id: `opt_${turnId}`,
      sessionId: active.id,
      turnId,
      role: 'user',
      blocks: [
        ...(displayText ? [{ type: 'text' as const, text: displayText }] : []),
        ...(attachments?.images ?? [])
      ],
      createdAt: Date.now()
    }
    const initialStream = createInitialLiveStream(turnId, Date.now())
    requestedTurns.set(active.id, turnId)
    set((s) => ({
      ...startRun(s, active, initialStream, [...active.messages, optimisticMsg], true),
      scrollToBottomNonce: s.scrollToBottomNonce + 1
    }))
    try {
      await window.api.chat.send({
        sessionId: active.id,
        turnId,
        text,
        attachments,
        command,
        confirmedSkills: attachments?.skills
      })
      return true
    } catch (err) {
      if (requestedTurns.get(active.id) === turnId) requestedTurns.delete(active.id)
      set((s) => rejectRun(s, active, initialStream, err, '发送消息失败，请检查引擎连接或 API 配置'))
      return false
    }
  },

  abortActiveRun: async () => {
    const active = get().activeSession
    if (!active) return
    await window.api.chat.abort(active.id)
  },

  respondApproval: async (approvalId, decision, customPrefix) => {
    const activeId = get().activeSession?.id
    set((s) => ({
      pendingApproval: null,
      pendingApprovalsBySession: activeId
        ? { ...s.pendingApprovalsBySession, [activeId]: null }
        : s.pendingApprovalsBySession
    }))
    await window.api.chat.approve(approvalId, decision, customPrefix)
    if (decision === 'allow_prefix') {
      const settings = await window.api.settings.get()
      set({ settings })
    }
  },

  compactContext: async () => {
    const active = get().activeSession
    if (!active || isRunBusy(get().agentStatus)) return false
    if (active.engineType === 'antigravity-acp' || active.engineType === 'codex-acp') {
      const sent = await get().sendMessage('/compact')
      if (sent) {
        get().showToast(
          active.engineType === 'codex-acp'
            ? '已向 Codex ACP 发送 /compact 压缩指令'
            : '已向 Google 反重力发送 /compact 压缩指令',
          3600
        )
      }
      return sent
    }
    let res: Awaited<ReturnType<typeof window.api.chat.compact>>
    let fresh: Awaited<ReturnType<typeof window.api.session.get>>
    try {
      res = await window.api.chat.compact(active.id)
      fresh = await window.api.session.get(active.id)
    } catch (error) {
      if (get().activeSession?.id === active.id) {
        get().showToast(error instanceof Error ? error.message : String(error))
      }
      return false
    }
    if (get().activeSession?.id !== active.id || isRunBusy(get().agentStatus)) return true
    set({
      activeSession: fresh,
      compactNotice:
        res.beforeTokens === res.afterTokens
          ? res.summary
          : `已精简模型上下文：${res.beforeTokens} → ${res.afterTokens} Tokens`
    })
    if (compactNoticeTimer) clearTimeout(compactNoticeTimer)
    compactNoticeTimer = setTimeout(() => {
      compactNoticeTimer = null
      set({ compactNotice: null })
    }, 5000)
    return true
  },

  undoFileChange: async (snapshotId: string) => {
    const res = await window.api.snapshot.undoFile(snapshotId)
    const active = get().activeSession
    if (res.ok && active) {
      const [fresh, files] = await Promise.all([
        window.api.session.get(active.id),
        window.api.workspace.listFiles(active.workspaceId)
      ])
      set({ activeSession: fresh, workspaceFiles: files })
    }
  },

  undoTurnChanges: async (turnId: string) => {
    const active = get().activeSession
    if (!active) return
    await window.api.snapshot.undoTurn(active.id, turnId)
    const [fresh, files] = await Promise.all([
      window.api.session.get(active.id),
      window.api.workspace.listFiles(active.workspaceId)
    ])
    set({ activeSession: fresh, workspaceFiles: files })
  },

  refreshTasks: async () => {
    const backgroundTasks = await window.api.task.list()
    set({ backgroundTasks })
  },

  stopTask: async (taskId: string) => {
    await window.api.task.stop(taskId)
    await get().refreshTasks()
  },

  ...createSettingsSlice(set, get, store),

  clearPendingJumpMessage: () => set({ pendingJumpMessageId: null }),
  requestScrollToBottom: () => set((s) => ({ scrollToBottomNonce: s.scrollToBottomNonce + 1 })),

  jumpToSessionMessage: async (sessionId: string, messageId: string) => {
    set({
      settingsOpen: false,
      primaryView: 'sessions',
      cmdkOpen: false,
      pendingJumpMessageId: messageId
    })
    if (get().activeSession?.id !== sessionId) {
      await get().selectSession(sessionId)
    }
  },

  renameSession: async (sessionId: string, title: string) => {
    const clean = title.trim()
    if (!clean) return
    const updated = await window.api.session.update(sessionId, { title: clean })
    set((s) => ({
      activeSession: s.activeSession?.id === sessionId ? { ...s.activeSession, ...updated } : s.activeSession,
      sessions: s.sessions.map((item) => (item.id === sessionId ? updated : item))
    }))
  },

  togglePinSession: async (sessionId: string) => {
    const target = get().sessions.find((s) => s.id === sessionId)
    if (!target) return
    await window.api.session.update(sessionId, { pinned: !target.pinned })
    const sessions = await window.api.session.list()
    const active = get().activeSession
    set({
      sessions,
      activeSession:
        active?.id === sessionId ? { ...active, pinned: !target.pinned } : active
    })
  },

  setSessionAgentPreset: async (agentPresetId: string) => {
    const active = get().activeSession
    if (!active) return
    const updated = await window.api.session.update(active.id, { agentPresetId })
    const preset = get().agentPresets.find((a) => a.id === agentPresetId)
    set((s) => ({
      activeSession:
        s.activeSession?.id === updated.id
          ? { ...s.activeSession, ...updated }
          : s.activeSession,
      sessions: s.sessions.map((item) => (item.id === updated.id ? updated : item))
    }))
    if (preset) {
      get().showToast(`当前对话已切换角色：${preset.name}`, 2600)
    }
  },

  clearCommandLogs: () =>
    set((s) => {
      const sid = s.activeSession?.id
      return {
        commandLogs: [],
        commandLogsBySession: sid
          ? { ...s.commandLogsBySession, [sid]: [] }
          : s.commandLogsBySession
      }
    }),

  closeSystemTab: (tab: SettingsTab) => {
    set((s) => {
      const remaining = s.openSystemTabs.filter((t) => t !== tab)
      if (s.settingsOpen && s.settingsTab === tab) {
        if (remaining.length > 0) {
          return {
            openSystemTabs: remaining,
            settingsOpen: true,
            settingsTab: remaining[remaining.length - 1]
          }
        }
        return { openSystemTabs: remaining, settingsOpen: false }
      }
      return { openSystemTabs: remaining }
    })
  },

  setSidebarGroupMode: (mode: 'project' | 'time') => set({ sidebarGroupMode: mode }),
  setChatViewMode: (mode: 'chat' | 'trace') => set({ chatViewMode: mode }),
  setSidebarOpen: (open: boolean) => set({ sidebarOpen: open }),
  setDrawerOpen: (open: boolean, tab?: DrawerTab) => {
    if (open && tab === 'files') {
      useDrawerTabs.getState().openOrActivateTab({ kind: 'files' })
    } else if (open && tab === 'terminal') {
      useDrawerTabs.getState().openOrActivateTab({ kind: 'terminal' })
    }
    set((s) => ({ drawerOpen: open, drawerTab: tab ?? s.drawerTab }))
  },
  setDrawerTab: (tab: DrawerTab) => {
    if (tab === 'files' || tab === 'terminal') {
      useDrawerTabs.getState().openOrActivateTab({ kind: tab })
    }
    set({ drawerTab: tab })
  },
  setDrawerWidth: (width: number) =>
    set((s) => {
      const winW = typeof window !== 'undefined' ? window.innerWidth : 1320
      const sidebarW = s.sidebarOpen ? 268 : 0
      const maxSafe = Math.max(300, Math.min(720, winW - sidebarW - 440))
      return { drawerWidth: Math.min(maxSafe, Math.max(300, Math.round(width))) }
    }),
  openFilePreview: (relPath: string | null) => {
    if (relPath) {
      useDrawerTabs.getState().openOrActivateTab({
        kind: 'file-preview',
        filePath: relPath,
        title: relPath.split(/[\\/]/).pop() || relPath
      })
    }
    set((s) => ({
      selectedFilePreviewPath: relPath,
      previewTarget: relPath
        ? {
            kind: 'file',
            title: relPath.split(/[\\/]/).pop() || relPath,
            filePath: relPath
          }
        : null,
      drawerOpen: relPath ? true : s.drawerOpen,
      drawerTab: relPath ? 'preview' : s.drawerTab
    }))
  },
  openPreviewUrl: (url: string, title?: string) => {
    const cleanTitle = title?.trim() || url.replace(/^https?:\/\//i, '').slice(0, 48)
    useDrawerTabs.getState().openOrActivateTab({
      kind: 'web-preview',
      url,
      title: cleanTitle
    })
    set({
      previewTarget: {
        kind: 'url',
        title: cleanTitle,
        url
      },
      drawerOpen: true,
      drawerTab: 'preview'
    })
  },
  clearPreviewTarget: () =>
    set({
      previewTarget: null,
      selectedFilePreviewPath: null
    }),
  openDiffSnapshot: (snapshotId: string | null) =>
    set((s) => {
      const matched = snapshotId
        ? s.activeSession?.changes.find((c) => c.snapshotId === snapshotId)
        : undefined
      if (matched) {
        return {
          selectedDiffSnapshotId: snapshotId,
          selectedFilePreviewPath: matched.relativePath,
          previewTarget: {
            kind: 'file',
            title: matched.relativePath.split(/[\\/]/).pop() || matched.relativePath,
            filePath: matched.relativePath
          },
          drawerOpen: true,
          drawerTab: 'preview'
        }
      }
      return { selectedDiffSnapshotId: snapshotId }
    }),
  refreshWorkspaceFiles: async () => {
    const wsId = get().activeWorkspaceId
    const ws = get().workspaces.find((w) => w.id === wsId)
    if (!ws?.rootPath) {
      set({ workspaceFiles: [] })
      return
    }
    const files = await window.api.workspace.listFiles(wsId)
    if (get().activeWorkspaceId === wsId) set({ workspaceFiles: files })
  },
  runQuickCommand: async (command: string) => {
    const clean = command.trim()
    if (!clean) return
    const wsId = get().activeWorkspaceId
    const sid = get().activeSession?.id ?? '_global'
    const runId = `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const initialEntry: CommandLogItem = {
      id: runId,
      command: clean,
      output: '',
      running: true,
      aborted: false,
      isError: false,
      createdAt: Date.now()
    }
    set((s) => {
      const prev = s.commandLogsBySession[sid] ?? []
      const next = [initialEntry, ...prev].slice(0, 40)
      const isActive = (s.activeSession?.id ?? '_global') === sid
      return {
        commandLogsBySession: { ...s.commandLogsBySession, [sid]: next },
        commandLogs: isActive ? next : s.commandLogs
      }
    })
    const res = await window.api.workspace.execCommand(wsId, clean, runId)
    set((s) => {
      const prev = s.commandLogsBySession[sid] ?? []
      const next = prev.map((item) =>
        item.id === runId
          ? {
              ...item,
              output: res.output || item.output,
              running: false,
              aborted: Boolean(res.aborted),
              isError: Boolean(res.isError),
              durationMs: res.durationMs
            }
          : item
      )
      const isActive = (s.activeSession?.id ?? '_global') === sid
      return {
        commandLogsBySession: { ...s.commandLogsBySession, [sid]: next },
        commandLogs: isActive ? next : s.commandLogs
      }
    })
  },
  stopQuickCommand: async (runId: string) => {
    await window.api.workspace.stopCommand(runId)
  },
  handleCommandOutput: (event) => {
    set((s) => {
      let changed = false
      const nextBySession: Record<string, CommandLogItem[]> = { ...s.commandLogsBySession }
      const activeSid = s.activeSession?.id ?? '_global'
      let nextActiveLogs = s.commandLogs

      for (const [sid, logs] of Object.entries(s.commandLogsBySession)) {
        const idx = logs.findIndex((item) => item.id === event.runId)
        if (idx === -1) continue
        changed = true
        const target = logs[idx]
        const updatedItem: CommandLogItem = {
          ...target,
          output: event.chunk ? target.output + event.chunk : target.output,
          running: event.done ? false : target.running,
          aborted: event.done ? Boolean(event.aborted) : target.aborted,
          isError: event.done ? Boolean(event.isError) : target.isError,
          durationMs: event.durationMs ?? target.durationMs
        }
        const nextList = [...logs]
        nextList[idx] = updatedItem
        nextBySession[sid] = nextList
        if (sid === activeSid) {
          nextActiveLogs = nextList
        }
      }

      if (!changed) return s
      return {
        commandLogsBySession: nextBySession,
        commandLogs: nextActiveLogs
      }
    })
  },
  fetchWebPreview: async (url: string) => {
    const sid = get().activeSession?.id ?? '_global'
    const res = await window.api.web.fetchPreview(url)
    if (!res.ok || !res.preview) {
      return { ok: false, error: res.error || '无法加载网页内容' }
    }
    const preview = res.preview
    set((s) => {
      const prev = s.webPreviewsBySession[sid] ?? []
      const next = [preview, ...prev.filter((p) => p.url !== preview.url)].slice(0, 20)
      const isActive = (s.activeSession?.id ?? '_global') === sid
      return {
        drawerOpen: true,
        drawerTab: 'preview',
        previewTarget: { kind: 'url', title: preview.title || preview.url, url: preview.url },
        webPreviewsBySession: { ...s.webPreviewsBySession, [sid]: next },
        webPreviews: isActive ? next : s.webPreviews
      }
    })
    return { ok: true }
  },
  removeWebPreview: (id: string) =>
    set((s) => {
      const sid = s.activeSession?.id ?? '_global'
      const next = (s.webPreviewsBySession[sid] ?? []).filter((p) => p.id !== id)
      return {
        webPreviewsBySession: { ...s.webPreviewsBySession, [sid]: next },
        webPreviews: next
      }
    }),
  showToast: (message: string, durationMs = 3200) => {
    if (toastNoticeTimer) clearTimeout(toastNoticeTimer)
    set({ toastNotice: message })
    toastNoticeTimer = setTimeout(() => {
      toastNoticeTimer = null
      set((s) => (s.toastNotice === message ? { toastNotice: null } : s))
    }, durationMs)
  },
  setSettingsOpen: (open: boolean, tab?: SettingsTab) =>
    set((s) => {
      const nextTab = tab ?? s.settingsTab
      if (open) {
        const nextTabs = s.openSystemTabs.includes(nextTab)
          ? s.openSystemTabs
          : [...s.openSystemTabs, nextTab].slice(-5)
        return { settingsOpen: true, settingsTab: nextTab, openSystemTabs: nextTabs }
      }
      return { settingsOpen: false, settingsTab: nextTab }
    }),
  setSettingsTab: (tab: SettingsTab) =>
    set((s) => ({
      settingsTab: tab,
      openSystemTabs: s.openSystemTabs.includes(tab)
        ? s.openSystemTabs
        : [...s.openSystemTabs, tab].slice(-5)
    })),
  setCmdkOpen: (open: boolean) => set({ cmdkOpen: open }),
  queueComposerFileRef: (relPath) => {
    const active = get().activeSession
    if (!active || !relPath) return
    updateDraft(active.id, (draft) => {
      const files = draft.workspaceId === active.workspaceId ? draft.files : []
      return { ...draft, workspaceId: active.workspaceId, files: files.includes(relPath) ? files : [...files, relPath] }
    })
  },
  queueComposerText: (text) => {
    const active = get().activeSession
    if (!active || !text) return
    updateDraft(active.id, (draft) => ({ ...draft, text: [draft.text.trimEnd(), text].filter(Boolean).join('\n') }))
  },
  clearError: () =>
    set((s) => {
      const activeId = s.activeSession?.id
      return {
        lastError: null,
        lastGoogleError: null,
        errorsBySession: activeId
          ? { ...s.errorsBySession, [activeId]: null }
          : s.errorsBySession
      }
    })
  }
})
