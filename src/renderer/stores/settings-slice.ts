import type { StateCreator } from 'zustand'
import type { AcpEngineType } from '../../shared/types/acp'
import type { AgentPresetInput } from '../../shared/types/agent-preset'
import type { McpServerConfig } from '../../shared/types/mcp'
import type { MemoryInput, MemoryScope } from '../../shared/types/memory'
import type { ProviderInput } from '../../shared/types/provider'
import type { ScheduledTaskInput } from '../../shared/types/schedule'
import type { AppSettings, SkillInput } from '../../shared/types/workspace'
import i18n from '../i18n'
import type { AppStoreState } from './app-state'

export type SettingsSlice = Pick<
  AppStoreState,
  | 'refreshTools'
  | 'refreshProviders'
  | 'saveProvider'
  | 'deleteProvider'
  | 'refreshMcpServers'
  | 'saveMcpServer'
  | 'deleteMcpServer'
  | 'connectMcpServer'
  | 'disconnectMcpServer'
  | 'refreshAcpState'
  | 'checkAcpCli'
  | 'connectAcp'
  | 'disconnectAcp'
  | 'launchAntigravityDesktop'
  | 'installOfficialAgyCli'
  | 'openAcpUsageTerminal'
  | 'updateSettings'
  | 'saveSearchKey'
  | 'refreshRulesAndSkills'
  | 'toggleSkill'
  | 'saveSkill'
  | 'deleteSkill'
  | 'openSkillsDir'
  | 'refreshMemories'
  | 'saveMemory'
  | 'deleteMemory'
  | 'clearMemories'
  | 'runDiagnostics'
  | 'openDataDir'
  | 'refreshAgentPresets'
  | 'saveAgentPreset'
  | 'deleteAgentPreset'
  | 'resetAgentPresets'
  | 'saveVoiceKey'
  | 'refreshUsageAnalytics'
  | 'refreshQuota'
  | 'clearUsageRecords'
  | 'refreshScheduledTasks'
  | 'saveScheduledTask'
  | 'deleteScheduledTask'
  | 'runScheduledTaskNow'
>

export const createSettingsSlice: StateCreator<AppStoreState, [], [], SettingsSlice> = (set, get) => ({
  refreshTools: async () => {
    const registeredTools = await window.api.tools.list()
    set({ registeredTools })
  },

  refreshProviders: async () => {
    const providers = await window.api.provider.list()
    set({ providers })
  },

  saveProvider: async (input: ProviderInput) => {
    const saved = await window.api.provider.save(input)
    const providers = await window.api.provider.list()
    set({ providers })
    return saved
  },

  deleteProvider: async (providerId: string) => {
    await window.api.provider.delete(providerId)
    const providers = await window.api.provider.list()
    set({ providers })
  },

  refreshMcpServers: async () => {
    const [mcpServers, registeredTools] = await Promise.all([
      window.api.mcp.list(),
      window.api.tools.list()
    ])
    set({ mcpServers, registeredTools })
  },

  saveMcpServer: async (config: McpServerConfig) => {
    const saved = await window.api.mcp.save(config)
    await get().refreshMcpServers()
    return saved
  },

  deleteMcpServer: async (serverId: string) => {
    await window.api.mcp.delete(serverId)
    await get().refreshMcpServers()
  },

  connectMcpServer: async (serverId: string) => {
    set((s) => ({
      mcpServers: s.mcpServers.map((item) =>
        item.config.id === serverId ? { ...item, status: 'connecting', error: undefined } : item
      )
    }))
    const state = await window.api.mcp.connect(serverId)
    await get().refreshMcpServers()
    return state
  },

  disconnectMcpServer: async (serverId: string) => {
    await window.api.mcp.disconnect(serverId)
    await get().refreshMcpServers()
  },

  refreshAcpState: async (engineType: AcpEngineType = 'antigravity-acp') => {
    const state = await window.api.acp.status(engineType)
    set(engineType === 'codex-acp' ? { codexAcpState: state } : { acpState: state })
  },

  checkAcpCli: async (engineType: AcpEngineType = 'antigravity-acp') => {
    const state = await window.api.acp.check(engineType)
    set(engineType === 'codex-acp' ? { codexAcpState: state } : { acpState: state })
    return state
  },

  connectAcp: async (engineType: AcpEngineType = 'antigravity-acp') => {
    set((s) =>
      engineType === 'codex-acp'
        ? {
            codexAcpState: s.codexAcpState
              ? { ...s.codexAcpState, status: 'connecting', error: undefined }
              : s.codexAcpState
          }
        : {
            acpState: s.acpState ? { ...s.acpState, status: 'connecting', error: undefined } : s.acpState
          }
    )
    const state = await window.api.acp.connect(get().activeWorkspaceId, engineType)
    set(engineType === 'codex-acp' ? { codexAcpState: state } : { acpState: state })
    return state
  },

  disconnectAcp: async (engineType: AcpEngineType = 'antigravity-acp') => {
    const state = await window.api.acp.disconnect(engineType)
    set(engineType === 'codex-acp' ? { codexAcpState: state } : { acpState: state })
    return state
  },

  launchAntigravityDesktop: async () => {
    return window.api.acp.launchDesktop()
  },

  installOfficialAgyCli: async (engineType: AcpEngineType = 'antigravity-acp') => {
    const res = await window.api.acp.installOfficialCli(engineType)
    set(engineType === 'codex-acp' ? { codexAcpState: res.state } : { acpState: res.state })
    return res
  },

  openAcpUsageTerminal: async (engineType: AcpEngineType = 'antigravity-acp') => {
    return window.api.acp.openUsageTerminal(engineType)
  },

  updateSettings: async (patch: Partial<AppSettings>) => {
    const settings = await window.api.settings.update(patch)
    void i18n.changeLanguage(settings.language)
    set({ settings })
  },

  saveSearchKey: async (engineId: string, apiKey: string) => {
    const settings = await window.api.settings.saveSearchKey(engineId, apiKey)
    set({ settings })
  },

  refreshRulesAndSkills: async () => {
    const rs = await window.api.workspace.getRulesAndSkills(get().activeWorkspaceId)
    set({ rules: rs.rules, skills: rs.skills })
  },

  toggleSkill: async (skillId: string, enabled: boolean) => {
    await window.api.settings.toggleSkill(skillId, enabled)
    await get().refreshRulesAndSkills()
  },

  saveSkill: async (input: SkillInput) => {
    const saved = await window.api.skills.save(input)
    await get().refreshRulesAndSkills()
    return saved
  },

  deleteSkill: async (skillId: string) => {
    await window.api.skills.delete(skillId)
    await get().refreshRulesAndSkills()
  },

  openSkillsDir: async (workspaceId?: string) => {
    await window.api.skills.openDir(workspaceId)
  },

  refreshMemories: async () => {
    const memories = await window.api.memory.list()
    set({ memories })
  },

  saveMemory: async (input: MemoryInput) => {
    const saved = await window.api.memory.save(input)
    await get().refreshMemories()
    return saved
  },

  deleteMemory: async (id: string) => {
    await window.api.memory.delete(id)
    await get().refreshMemories()
  },

  clearMemories: async (scope?: MemoryScope) => {
    await window.api.memory.clear(scope)
    await get().refreshMemories()
  },

  runDiagnostics: async (checkNetwork?: boolean) => {
    const report = await window.api.diagnostics.run({ checkNetwork })
    set({ diagnosticsReport: report })
    return report
  },

  openDataDir: async () => {
    await window.api.diagnostics.openDataDir()
  },

  refreshAgentPresets: async () => {
    const agentPresets = await window.api.agents.list()
    set({ agentPresets })
  },

  saveAgentPreset: async (input: AgentPresetInput) => {
    const saved = await window.api.agents.save(input)
    await get().refreshAgentPresets()
    return saved
  },

  deleteAgentPreset: async (id: string) => {
    await window.api.agents.delete(id)
    const [agentPresets, sessions] = await Promise.all([
      window.api.agents.list(),
      window.api.session.list()
    ])
    set((s) => ({
      agentPresets,
      sessions,
      activeSession:
        s.activeSession && s.activeSession.agentPresetId === id
          ? { ...s.activeSession, agentPresetId: 'agent-general' }
          : s.activeSession
    }))
  },

  resetAgentPresets: async () => {
    const agentPresets = await window.api.agents.resetBuiltins()
    set({ agentPresets })
  },

  saveVoiceKey: async (apiKey: string) => {
    const settings = await window.api.voice.saveKey(apiKey)
    set({ settings })
  },

  refreshUsageAnalytics: async (days?: 7 | 30 | 0) => {
    const targetDays = days ?? get().usageDays
    const usageAnalytics = await window.api.usage.analytics(targetDays)
    set({ usageDays: targetDays, usageAnalytics })
    return usageAnalytics
  },

  refreshQuota: async (forceRefresh = false) => {
    set({ quotaLoading: true })
    try {
      const quotaSnapshot = await window.api.usage.quota(forceRefresh)
      set({ quotaSnapshot, quotaLoading: false })
      return quotaSnapshot
    } catch {
      set({ quotaLoading: false })
      return get().quotaSnapshot
    }
  },

  clearUsageRecords: async () => {
    await window.api.usage.clear()
    await Promise.all([get().refreshUsageAnalytics(), get().refreshQuota(false)])
  },

  refreshScheduledTasks: async () => {
    const scheduledTasks = await window.api.schedules.list()
    set({ scheduledTasks })
  },

  saveScheduledTask: async (input: ScheduledTaskInput) => {
    const saved = await window.api.schedules.save(input)
    await get().refreshScheduledTasks()
    return saved
  },

  deleteScheduledTask: async (id: string) => {
    await window.api.schedules.delete(id)
    await get().refreshScheduledTasks()
  },

  runScheduledTaskNow: async (id: string) => {
    const res = await window.api.schedules.runNow(id)
    const [scheduledTasks, sessions] = await Promise.all([
      window.api.schedules.list(),
      window.api.session.list()
    ])
    set({ scheduledTasks, sessions })
    return res
  }
})
