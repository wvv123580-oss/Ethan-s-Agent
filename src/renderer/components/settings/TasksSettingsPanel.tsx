import { useShallow } from 'zustand/react/shallow'
import React, { useState } from 'react'
import {
  ArrowSquareOut,
  Clock,
  PencilSimple,
  Play,
  Plus,
  Trash
} from '@phosphor-icons/react'
import type { SessionEngineType } from '../../../shared/types/acp'
import type { ScheduledTask } from '../../../shared/types/schedule'
import { useAppStore } from '../../stores/appStore'
import { CustomSelect } from '../ui/CustomSelect'

const INTERVAL_PRESETS = [
  { minutes: 15, label: '每 15 分钟' },
  { minutes: 60, label: '每 1 小时' },
  { minutes: 360, label: '每 6 小时' },
  { minutes: 1440, label: '每天一次' },
  { minutes: 10080, label: '每周一次' }
]

function formatInterval(minutes: number): string {
  const found = INTERVAL_PRESETS.find((p) => p.minutes === minutes)
  if (found) return found.label
  if (minutes < 60) return `每 ${minutes} 分钟`
  if (minutes % 1440 === 0) return `每 ${minutes / 1440} 天`
  if (minutes % 60 === 0) return `每 ${minutes / 60} 小时`
  return `每 ${minutes} 分钟`
}

function formatTimeShort(ts?: number): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

export const TasksSettingsPanel: React.FC = () => {
  const { scheduledTasks, workspaces, agentPresets, saveScheduledTask, deleteScheduledTask, runScheduledTaskNow, selectSession } = useAppStore(useShallow((state) => ({
    scheduledTasks: state.scheduledTasks,
    workspaces: state.workspaces,
    agentPresets: state.agentPresets,
    saveScheduledTask: state.saveScheduledTask,
    deleteScheduledTask: state.deleteScheduledTask,
    runScheduledTaskNow: state.runScheduledTaskNow,
    selectSession: state.selectSession
  })))

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | undefined>(undefined)
  const [name, setName] = useState('')
  const [prompt, setPrompt] = useState('')
  const [intervalMinutes, setIntervalMinutes] = useState(1440)
  const [workspaceId, setWorkspaceId] = useState('ws-general')
  const [engineType, setEngineType] = useState<SessionEngineType>('antigravity-acp')
  const [agentPresetId, setAgentPresetId] = useState('agent-general')
  const [enabled, setEnabled] = useState(true)
  const [saving, setSaving] = useState(false)
  const [runningId, setRunningId] = useState<string | null>(null)

  const openNewForm = (): void => {
    setEditingId(undefined)
    setName('')
    setPrompt('')
    setIntervalMinutes(1440)
    setWorkspaceId('ws-general')
    setEngineType('antigravity-acp')
    setAgentPresetId('agent-general')
    setEnabled(true)
    setFormOpen(true)
  }

  const openEditForm = (task: ScheduledTask): void => {
    setEditingId(task.id)
    setName(task.name)
    setPrompt(task.prompt)
    setIntervalMinutes(task.intervalMinutes)
    setWorkspaceId(task.workspaceId)
    setEngineType(task.engineType)
    setAgentPresetId(task.agentPresetId ?? 'agent-general')
    setEnabled(task.enabled)
    setFormOpen(true)
  }

  const handleSave = async (): Promise<void> => {
    if (!name.trim() || !prompt.trim() || saving) return
    setSaving(true)
    try {
      await saveScheduledTask({
        id: editingId,
        name: name.trim(),
        prompt: prompt.trim(),
        intervalMinutes,
        workspaceId,
        engineType,
        agentPresetId,
        enabled
      })
      setFormOpen(false)
      setEditingId(undefined)
    } finally {
      setSaving(false)
    }
  }

  const handleToggle = async (task: ScheduledTask): Promise<void> => {
    await saveScheduledTask({
      id: task.id,
      name: task.name,
      prompt: task.prompt,
      intervalMinutes: task.intervalMinutes,
      workspaceId: task.workspaceId,
      engineType: task.engineType,
      agentPresetId: task.agentPresetId,
      enabled: !task.enabled
    })
  }

  const handleRunNow = async (task: ScheduledTask): Promise<void> => {
    if (runningId) return
    setRunningId(task.id)
    try {
      await runScheduledTaskNow(task.id)
    } finally {
      setRunningId(null)
    }
  }

  return (
    <div className="max-w-3xl space-y-5 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            定时任务
          </h2>
          <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
            让助手按计划自动执行例行工作（如每日资讯汇总、定期检查目录或生成汇报），结果会自动沉淀为独立对话。
          </p>
        </div>

        <button
          type="button"
          onClick={openNewForm}
          className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg font-medium flex items-center gap-1.5 cursor-pointer"
        >
          <Plus size={13} weight="bold" aria-hidden="true" />
          <span>新建定时任务</span>
        </button>
      </div>

      {formOpen && (
        <div
          className="lg-panel-enter rounded-xl border p-4 space-y-3 bg-white"
          style={{ borderColor: '#111111' }}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
              {editingId ? '编辑定时任务' : '创建定时任务'}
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
                任务名称
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：每日科技要闻简报"
                className="ea-focus w-full h-9 px-3 rounded-lg border bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
              />
            </div>

            <div>
              <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                执行频率
              </label>
              <CustomSelect
                value={String(intervalMinutes)}
                onChange={(v) => setIntervalMinutes(Number(v))}
                className="w-full h-9"
                options={INTERVAL_PRESETS.map((p) => ({
                  value: String(p.minutes),
                  label: p.label
                }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                执行引擎
              </label>
              <CustomSelect
                value={engineType}
                onChange={(v) => setEngineType(v as SessionEngineType)}
                className="w-full h-9"
                options={[
                  { value: 'antigravity-acp', label: 'Google 反重力' },
                  { value: 'codex-acp', label: 'Codex ACP' },
                  { value: 'third-party-api', label: '自定义 API' }
                ]}
              />
            </div>

            <div>
              <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                绑定文件夹
              </label>
              <CustomSelect
                value={workspaceId}
                onChange={setWorkspaceId}
                className="w-full h-9"
                options={workspaces.map((w) => ({
                  value: w.id,
                  label: w.rootPath ? w.name : '通用对话（无目录）'
                }))}
              />
            </div>

            <div>
              <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                助手角色
              </label>
              <CustomSelect
                value={agentPresetId}
                onChange={setAgentPresetId}
                className="w-full h-9"
                options={agentPresets.map((p) => ({
                  value: p.id,
                  label: p.name
                }))}
              />
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
              定时执行的指令内容
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="例如：帮我联网检索今天最重要的 5 条 AI 产品动态，整理成 300 字以内简报。"
              className="ea-focus w-full p-2.5 rounded-lg border resize-y bg-white leading-relaxed"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!name.trim() || !prompt.trim() || saving}
              onClick={() => void handleSave()}
              className="ea-focus lg-blue-btn h-8 px-4 rounded-lg font-medium cursor-pointer disabled:opacity-40"
            >
              {saving ? '保存中...' : '保存任务'}
            </button>
          </div>
        </div>
      )}

      {scheduledTasks.length === 0 ? (
        <div
          className="rounded-xl border p-8 text-center space-y-2"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)',
            color: 'var(--lg-text-muted)'
          }}
        >
          <div className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
            还没有配置定时任务
          </div>
          <div>点击右上角「新建定时任务」，应用运行时将按计划自动执行并生成汇报对话。</div>
        </div>
      ) : (
        <div className="lg-stagger space-y-2.5">
          {scheduledTasks.map((task) => {
            const ws = workspaces.find((w) => w.id === task.workspaceId)
            const isRunning = runningId === task.id || task.lastStatus === 'running'
            return (
              <div
                key={task.id}
                className="lg-surface-card rounded-xl p-4 space-y-2.5"
                style={{ opacity: task.enabled ? 1 : 0.65 }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${isRunning ? 'lg-pulse-dot' : ''}`}
                        style={{
                          background: isRunning
                            ? 'var(--lg-blue)'
                            : task.lastStatus === 'error'
                              ? 'var(--lg-danger)'
                              : task.enabled
                                ? '#111111'
                                : '#D4D4D8'
                        }}
                      />
                      <span className="font-semibold text-sm" style={{ color: 'var(--lg-text-primary)' }}>
                        {task.name}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-md border inline-flex items-center gap-1"
                        style={{
                          background: 'var(--lg-content-subtle)',
                          borderColor: 'var(--lg-border-hairline)',
                          color: 'var(--lg-text-secondary)'
                        }}
                      >
                        <Clock size={11} aria-hidden="true" />
                        {formatInterval(task.intervalMinutes)}
                      </span>
                      {ws?.rootPath && (
                        <span style={{ color: 'var(--lg-text-muted)' }}>· {ws.name}</span>
                      )}
                    </div>
                    <p className="leading-relaxed line-clamp-2" style={{ color: 'var(--lg-text-secondary)' }}>
                      {task.prompt}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => void handleRunNow(task)}
                      className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border font-medium flex items-center gap-1 cursor-pointer bg-white hover:bg-zinc-50 disabled:opacity-40"
                      style={{
                        borderColor: 'var(--lg-border-hairline)',
                        color: 'var(--lg-text-primary)'
                      }}
                    >
                      <Play size={11} weight="fill" aria-hidden="true" />
                      <span>{isRunning ? '运行中...' : '立即运行'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggle(task)}
                      className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border cursor-pointer font-medium"
                      style={{
                        background: task.enabled ? 'var(--lg-blue-soft)' : '#FFFFFF',
                        borderColor: task.enabled
                          ? 'var(--lg-border-blue)'
                          : 'var(--lg-border-hairline)',
                        color: task.enabled ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                      }}
                    >
                      {task.enabled ? '已启用' : '已暂停'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(task)}
                      className="ea-focus lg-interactive w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer bg-white hover:bg-zinc-50"
                      style={{
                        borderColor: 'var(--lg-border-hairline)',
                        color: 'var(--lg-text-secondary)'
                      }}
                      title="编辑"
                    >
                      <PencilSimple size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteScheduledTask(task.id)}
                      className="ea-focus lg-interactive w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer bg-white hover:bg-red-50"
                      style={{
                        borderColor: 'var(--lg-border-hairline)',
                        color: 'var(--lg-danger)'
                      }}
                      title="删除"
                    >
                      <Trash size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div
                  className="pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] ea-tabular"
                  style={{
                    borderColor: 'var(--lg-border-hairline)',
                    color: 'var(--lg-text-muted)'
                  }}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span>上次运行：{formatTimeShort(task.lastRunAt)}</span>
                    <span>下次计划：{task.enabled ? formatTimeShort(task.nextRunAt) : '已暂停'}</span>
                    {task.lastError && (
                      <span style={{ color: 'var(--lg-danger)' }}>失败：{task.lastError}</span>
                    )}
                  </div>
                  {task.lastSessionId && (
                    <button
                      type="button"
                      onClick={() => void selectSession(task.lastSessionId!)}
                      className="inline-flex items-center gap-1 cursor-pointer hover:underline font-medium"
                      style={{ color: 'var(--lg-blue)' }}
                    >
                      <span>查看上次结果</span>
                      <ArrowSquareOut size={11} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
