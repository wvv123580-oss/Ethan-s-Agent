import { useShallow } from 'zustand/react/shallow'
import React, { useState } from 'react'
import {
  ArrowCounterClockwise,
  BookOpen,
  ChartBar,
  Code,
  Compass,
  PencilSimple,
  PenNib,
  Plus,
  Robot,
  Sparkle,
  Trash
} from '@phosphor-icons/react'
import type { PermissionMode } from '../../../shared/types/agent'
import type { AgentPreset, AgentPresetIcon } from '../../../shared/types/agent-preset'
import { useAppStore } from '../../stores/appStore'
import { CustomSelect } from '../ui/CustomSelect'

const ICON_OPTIONS: Array<{
  value: AgentPresetIcon
  label: string
  Icon: React.FC<{ size?: number; className?: string }>
}> = [
  { value: 'sparkle', label: '全能', Icon: Sparkle },
  { value: 'code', label: '代码', Icon: Code },
  { value: 'pen', label: '写作', Icon: PenNib },
  { value: 'chart', label: '分析', Icon: ChartBar },
  { value: 'compass', label: '规划', Icon: Compass },
  { value: 'book', label: '文档', Icon: BookOpen },
  { value: 'robot', label: '专家', Icon: Robot }
]

export function getAgentIconComponent(
  icon?: AgentPresetIcon
): React.FC<{ size?: number; className?: string; style?: React.CSSProperties }> {
  const found = ICON_OPTIONS.find((item) => item.value === icon)
  return found ? found.Icon : Sparkle
}

export const AgentsSettingsPanel: React.FC = () => {
  const { agentPresets, activeSession, saveAgentPreset, deleteAgentPreset, resetAgentPresets, createNewSession, setSessionAgentPreset, setSettingsOpen } = useAppStore(useShallow((state) => ({
    agentPresets: state.agentPresets,
    activeSession: state.activeSession,
    saveAgentPreset: state.saveAgentPreset,
    deleteAgentPreset: state.deleteAgentPreset,
    resetAgentPresets: state.resetAgentPresets,
    createNewSession: state.createNewSession,
    setSessionAgentPreset: state.setSessionAgentPreset,
    setSettingsOpen: state.setSettingsOpen
  })))

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | undefined>(undefined)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [systemPrompt, setSystemPrompt] = useState('')
  const [icon, setIcon] = useState<AgentPresetIcon>('robot')
  const [recommendedPerm, setRecommendedPerm] = useState<PermissionMode>('standard')
  const [saving, setSaving] = useState(false)

  const openNewForm = (): void => {
    setEditingId(undefined)
    setName('')
    setDescription('')
    setSystemPrompt('')
    setIcon('robot')
    setRecommendedPerm('standard')
    setFormOpen(true)
  }

  const openEditForm = (preset: AgentPreset): void => {
    setEditingId(preset.id)
    setName(preset.name)
    setDescription(preset.description)
    setSystemPrompt(preset.systemPrompt)
    setIcon(preset.icon)
    setRecommendedPerm(preset.recommendedPermissionMode ?? 'standard')
    setFormOpen(true)
  }

  const handleSave = async (): Promise<void> => {
    if (!name.trim() || saving) return
    setSaving(true)
    try {
      await saveAgentPreset({
        id: editingId,
        name: name.trim(),
        description: description.trim() || '自定义助手角色',
        systemPrompt: systemPrompt.trim(),
        icon,
        recommendedPermissionMode: recommendedPerm
      })
      setFormOpen(false)
      setEditingId(undefined)
    } finally {
      setSaving(false)
    }
  }

  const handleStartWithPreset = async (presetId: string): Promise<void> => {
    await createNewSession(undefined, undefined, presetId)
    setSettingsOpen(false)
  }

  return (
    <div className="max-w-3xl space-y-5 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            助手角色
          </h2>
          <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
            为不同任务定制专属身份与思考方式；支持在每个对话中随时切换角色，互不干扰。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void resetAgentPresets()}
            className="ea-focus lg-interactive h-8 px-3 rounded-lg border font-medium flex items-center gap-1.5 cursor-pointer bg-white hover:bg-zinc-50"
            style={{
              borderColor: 'var(--lg-border-hairline)',
              color: 'var(--lg-text-secondary)'
            }}
            title="恢复系统内置的 4 个默认角色（保留你的自定义角色）"
          >
            <ArrowCounterClockwise size={13} aria-hidden="true" />
            <span>恢复内置默认</span>
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={13} weight="bold" aria-hidden="true" />
            <span>新建角色</span>
          </button>
        </div>
      </div>

      {formOpen && (
        <div
          className="lg-panel-enter rounded-xl border p-4 space-y-3 bg-white"
          style={{ borderColor: '#111111' }}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
              {editingId ? '编辑助手角色' : '创建自定义助手角色'}
            </span>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="cursor-pointer hover:underline"
              style={{ color: 'var(--lg-text-muted)' }}
            >
              取消
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                角色名称
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：法务审阅顾问 / 英语口语陪练"
                className="ea-focus w-full h-9 px-3 rounded-lg border bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
              />
            </div>

            <div>
              <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                默认执行权限
              </label>
              <CustomSelect
                value={recommendedPerm}
                onChange={(v) => setRecommendedPerm(v as PermissionMode)}
                className="w-full h-9"
                options={[
                  { value: 'standard', label: '操作前询问（推荐）' },
                  { value: 'ask', label: '每次操作都确认' },
                  { value: 'auto', label: '自动执行' }
                ]}
              />
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
              一句话定位说明
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="简短描述这个角色擅长处理什么场景"
              className="ea-focus w-full h-9 px-3 rounded-lg border bg-white"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
            />
          </div>

          <div>
            <label className="block font-medium mb-1.5" style={{ color: 'var(--lg-text-secondary)' }}>
              角色图标
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ICON_OPTIONS.map((opt) => {
                const IconComp = opt.Icon
                const active = icon === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setIcon(opt.value)}
                    className="ea-focus lg-interactive h-8 px-2.5 rounded-lg border flex items-center gap-1.5 cursor-pointer"
                    style={{
                      background: active ? '#111111' : '#FFFFFF',
                      borderColor: active ? '#111111' : 'var(--lg-border-hairline)',
                      color: active ? '#FFFFFF' : 'var(--lg-text-secondary)'
                    }}
                  >
                    <IconComp size={13} />
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
              角色系统指令（System Prompt）
            </label>
            <textarea
              rows={4}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="描述该角色的专业背景、思考步骤、输出风格与边界约束..."
              className="ea-focus w-full p-2.5 rounded-lg border resize-y bg-white leading-relaxed"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!name.trim() || saving}
              onClick={() => void handleSave()}
              className="ea-focus lg-blue-btn h-8 px-4 rounded-lg font-medium cursor-pointer disabled:opacity-40"
            >
              {saving ? '保存中...' : '保存角色'}
            </button>
          </div>
        </div>
      )}

      <div className="lg-stagger grid grid-cols-1 md:grid-cols-2 gap-3">
        {agentPresets.map((preset) => {
          const IconComp = getAgentIconComponent(preset.icon)
          const isActiveInChat = (activeSession?.agentPresetId ?? 'agent-general') === preset.id
          return (
            <div
              key={preset.id}
              className="lg-surface-card rounded-xl p-4 flex flex-col justify-between gap-3"
              style={{
                borderColor: isActiveInChat ? 'var(--lg-border-blue)' : undefined
              }}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
                      style={{
                        background: isActiveInChat ? 'var(--lg-blue-soft)' : 'var(--lg-content-subtle)',
                        borderColor: isActiveInChat
                          ? 'var(--lg-border-blue)'
                          : 'var(--lg-border-hairline)',
                        color: isActiveInChat ? 'var(--lg-blue)' : '#111111'
                      }}
                    >
                      <IconComp size={15} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-sm truncate" style={{ color: 'var(--lg-text-primary)' }}>
                          {preset.name}
                        </span>
                        {isActiveInChat && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                            style={{ background: 'var(--lg-blue-soft)', color: 'var(--lg-blue)' }}
                          >
                            当前对话
                          </span>
                        )}
                      </div>
                      <div className="truncate mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                        {preset.isBuiltin ? '系统预设' : '自定义角色'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditForm(preset)}
                      className="ea-focus lg-interactive w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer bg-white hover:bg-zinc-50"
                      style={{
                        borderColor: 'var(--lg-border-hairline)',
                        color: 'var(--lg-text-secondary)'
                      }}
                      title="编辑角色"
                    >
                      <PencilSimple size={13} aria-hidden="true" />
                    </button>
                    {!preset.isBuiltin && (
                      <button
                        type="button"
                        onClick={() => void deleteAgentPreset(preset.id)}
                        className="ea-focus lg-interactive w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer bg-white hover:bg-red-50"
                        style={{
                          borderColor: 'var(--lg-border-hairline)',
                          color: 'var(--lg-danger)'
                        }}
                        title="删除角色"
                      >
                        <Trash size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <p className="leading-relaxed" style={{ color: 'var(--lg-text-secondary)' }}>
                  {preset.description}
                </p>
              </div>

              <div
                className="pt-2.5 border-t flex items-center justify-between gap-2"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <button
                  type="button"
                  disabled={isActiveInChat || !activeSession}
                  onClick={() => void setSessionAgentPreset(preset.id)}
                  className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border font-medium cursor-pointer bg-white hover:bg-zinc-50 disabled:opacity-40"
                  style={{
                    borderColor: 'var(--lg-border-hairline)',
                    color: 'var(--lg-text-primary)'
                  }}
                >
                  {isActiveInChat ? '已应用到当前对话' : '应用到当前对话'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleStartWithPreset(preset.id)}
                  className="ea-focus lg-interactive h-7 px-2.5 rounded-lg font-medium cursor-pointer"
                  style={{ color: 'var(--lg-blue)' }}
                >
                  以此新建对话
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
