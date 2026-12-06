import { useShallow } from 'zustand/react/shallow'
import React, { useMemo, useState } from 'react'
import { MagnifyingGlass, PencilSimple, Plus, PushPin, Trash } from '@phosphor-icons/react'
import type { MemoryCategory, MemoryItem, MemoryScope } from '../../../shared/types/memory'
import { useAppStore } from '../../stores/appStore'
import { CustomCheckbox } from '../ui/CustomCheckbox'
import { CustomSelect } from '../ui/CustomSelect'

const CATEGORY_OPTIONS: Array<{ value: MemoryCategory; label: string }> = [
  { value: 'preference', label: '个人偏好' },
  { value: 'fact', label: '背景信息' },
  { value: 'workflow', label: '工作习惯' },
  { value: 'project', label: '项目约定' }
]

const CATEGORY_LABEL_MAP: Record<MemoryCategory, string> = {
  preference: '个人偏好',
  fact: '背景信息',
  workflow: '工作习惯',
  project: '项目约定'
}

export const MemorySettingsPanel: React.FC = () => {
  const { memories, settings, workspaces, activeWorkspaceId, updateSettings, saveMemory, deleteMemory, clearMemories } = useAppStore(useShallow((state) => ({
    memories: state.memories,
    settings: state.settings,
    workspaces: state.workspaces,
    activeWorkspaceId: state.activeWorkspaceId,
    updateSettings: state.updateSettings,
    saveMemory: state.saveMemory,
    deleteMemory: state.deleteMemory,
    clearMemories: state.clearMemories
  })))

  const [filterCat, setFilterCat] = useState<'all' | MemoryCategory>('all')
  const [query, setQuery] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [category, setCategory] = useState<MemoryCategory>('preference')
  const [scope, setScope] = useState<MemoryScope>('global')
  const [editingWorkspaceId, setEditingWorkspaceId] = useState<string | undefined>(undefined)
  const [editingEnabled, setEditingEnabled] = useState(true)
  const [editingSource, setEditingSource] = useState<MemoryItem['source']>('user')
  const [pinned, setPinned] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)

  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId)
  const hasBoundWorkspace = Boolean(activeWs?.rootPath)
  const memoryEnabled = settings?.memoryEnabled ?? true

  const wsNameMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const w of workspaces) map.set(w.id, w.name)
    return map
  }, [workspaces])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return memories.filter((m) => {
      if (filterCat !== 'all' && m.category !== filterCat) return false
      if (!q) return true
      return m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q)
    })
  }, [memories, filterCat, query])

  const openNewForm = (): void => {
    setEditingId(null)
    setTitle('')
    setContent('')
    setCategory('preference')
    setScope('global')
    setEditingWorkspaceId(undefined)
    setEditingEnabled(true)
    setEditingSource('user')
    setPinned(false)
    setFormOpen(true)
  }

  const openEditForm = (item: MemoryItem): void => {
    setEditingId(item.id)
    setTitle(item.title)
    setContent(item.content)
    setCategory(item.category)
    setScope(item.scope)
    setEditingWorkspaceId(item.workspaceId)
    setEditingEnabled(item.enabled)
    setEditingSource(item.source)
    setPinned(item.pinned)
    setFormOpen(true)
  }

  const handleSave = async (): Promise<void> => {
    if (!title.trim() || !content.trim() || saving) return
    setSaving(true)
    try {
      const targetWorkspaceId =
        scope === 'workspace'
          ? editingWorkspaceId || (hasBoundWorkspace ? activeWorkspaceId : undefined)
          : undefined
      const resolvedScope: MemoryScope = targetWorkspaceId ? 'workspace' : 'global'
      await saveMemory({
        id: editingId ?? undefined,
        title: title.trim(),
        content: content.trim(),
        category,
        scope: resolvedScope,
        workspaceId: targetWorkspaceId,
        source: editingId ? editingSource : 'user',
        enabled: editingId ? editingEnabled : true,
        pinned
      })
      setFormOpen(false)
      setEditingId(null)
    } finally {
      setSaving(false)
    }
  }

  const handleToggleEnabled = async (item: MemoryItem): Promise<void> => {
    await saveMemory({
      id: item.id,
      title: item.title,
      content: item.content,
      category: item.category,
      scope: item.scope,
      workspaceId: item.workspaceId,
      source: item.source,
      enabled: !item.enabled,
      pinned: item.pinned
    })
  }

  const handleTogglePin = async (item: MemoryItem): Promise<void> => {
    await saveMemory({
      id: item.id,
      title: item.title,
      content: item.content,
      category: item.category,
      scope: item.scope,
      workspaceId: item.workspaceId,
      source: item.source,
      enabled: item.enabled,
      pinned: !item.pinned
    })
  }

  return (
    <div className="max-w-3xl space-y-5 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            长期记忆
          </h2>
          <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
            跨对话记住你的回答偏好、常用背景与项目习惯；在对话中对助手说「记住这一点」也会自动保存。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void updateSettings({ memoryEnabled: !memoryEnabled })}
            className="ea-focus lg-interactive h-8 px-3 rounded-lg border font-medium cursor-pointer"
            style={{
              background: memoryEnabled ? 'var(--lg-blue-soft)' : '#FFFFFF',
              borderColor: memoryEnabled ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)',
              color: memoryEnabled ? 'var(--lg-blue)' : 'var(--lg-text-secondary)'
            }}
          >
            {memoryEnabled ? '记忆已开启' : '记忆已暂停'}
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={13} weight="bold" aria-hidden="true" />
            <span>新增记忆</span>
          </button>
        </div>
      </div>

      {/* Create / Edit Form */}
      {formOpen && (
        <div
          className="lg-panel-enter rounded-xl border p-4 space-y-3 bg-white"
          style={{ borderColor: '#111111' }}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
              {editingId ? '编辑记忆' : '添加一条长期记忆'}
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
                简短标题
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：回答简洁中文、代码注释风格"
                className="ea-focus w-full h-9 px-3 rounded-lg border bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                  分类
                </label>
                <CustomSelect
                  value={category}
                  onChange={(v) => setCategory(v as MemoryCategory)}
                  className="w-full h-9"
                  options={CATEGORY_OPTIONS}
                />
              </div>
              <div>
                <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                  生效范围
                </label>
                <CustomSelect
                  value={scope}
                  onChange={(v) => setScope(v as MemoryScope)}
                  className="w-full h-9"
                  options={[
                    { value: 'global', label: '所有对话（全局）' },
                    ...(hasBoundWorkspace
                      ? [{ value: 'workspace', label: `仅当前文件夹 (${activeWs?.name})` }]
                      : [])
                  ]}
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
              记忆内容
            </label>
            <textarea
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="写清楚你希望助手长期记住的习惯、偏好或背景信息..."
              className="ea-focus w-full p-2.5 rounded-lg border resize-none bg-white leading-relaxed"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
            />
          </div>

          <div className="flex items-center justify-between pt-1">
            <CustomCheckbox
              checked={pinned}
              onChange={setPinned}
              label="置顶此记忆（优先注入）"
            />

            <button
              type="button"
              disabled={!title.trim() || !content.trim() || saving}
              onClick={() => void handleSave()}
              className="ea-focus lg-blue-btn h-8 px-4 rounded-lg font-medium cursor-pointer disabled:opacity-40"
            >
              {saving ? '保存中...' : '保存记忆'}
            </button>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {[{ value: 'all' as const, label: '全部' }, ...CATEGORY_OPTIONS].map((tab) => {
            const active = filterCat === tab.value
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setFilterCat(tab.value)}
                className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border font-medium cursor-pointer"
                style={{
                  background: active ? '#111111' : '#FFFFFF',
                  borderColor: active ? '#111111' : 'var(--lg-border-hairline)',
                  color: active ? '#FFFFFF' : 'var(--lg-text-secondary)'
                }}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <MagnifyingGlass
              size={13}
              className="pointer-events-none absolute left-2.5 top-2"
              style={{ color: 'var(--lg-text-muted)' }}
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索记忆..."
              className="ea-focus h-7 w-44 pl-7 pr-2.5 rounded-lg border bg-white"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
            />
          </div>

          {memories.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (!confirmClear) {
                  setConfirmClear(true)
                  setTimeout(() => setConfirmClear(false), 3000)
                } else {
                  setConfirmClear(false)
                  void clearMemories()
                }
              }}
              className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border cursor-pointer"
              style={{
                borderColor: confirmClear ? 'var(--lg-danger)' : 'var(--lg-border-hairline)',
                color: confirmClear ? 'var(--lg-danger)' : 'var(--lg-text-muted)',
                background: '#FFFFFF'
              }}
            >
              {confirmClear ? '再点一次确认清空' : '清空全部'}
            </button>
          )}
        </div>
      </div>

      {/* Memories List */}
      {filtered.length === 0 ? (
        <div
          className="rounded-xl border p-8 text-center space-y-2"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)',
            color: 'var(--lg-text-muted)'
          }}
        >
          <div className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
            {memories.length === 0 ? '还没有保存任何长期记忆' : '未找到匹配的记忆条目'}
          </div>
          <div>
            {memories.length === 0
              ? '点击右上角「新增记忆」，或在对话里告诉助手「请记住我喜欢简洁的条理式回答」。'
              : '换个关键词或分类筛选试试。'}
          </div>
        </div>
      ) : (
        <div className="lg-stagger space-y-2">
          {filtered.map((item) => {
            const wsName = item.workspaceId ? wsNameMap.get(item.workspaceId) : undefined
            return (
              <div
                key={item.id}
                className="lg-card-hover rounded-xl border p-3.5 bg-white space-y-2"
                style={{
                  borderColor: item.pinned ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)',
                  opacity: item.enabled ? 1 : 0.65
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-sm" style={{ color: 'var(--lg-text-primary)' }}>
                        {item.title}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-md border"
                        style={{
                          background: 'var(--lg-content-subtle)',
                          borderColor: 'var(--lg-border-hairline)',
                          color: 'var(--lg-text-secondary)'
                        }}
                      >
                        {CATEGORY_LABEL_MAP[item.category]}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-md border"
                        style={{
                          background: item.scope === 'workspace' ? 'var(--lg-blue-soft)' : '#FFFFFF',
                          borderColor:
                            item.scope === 'workspace'
                              ? 'var(--lg-border-blue)'
                              : 'var(--lg-border-hairline)',
                          color:
                            item.scope === 'workspace' ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                        }}
                      >
                        {item.scope === 'workspace'
                          ? `工作区：${wsName ?? '已绑定目录'}`
                          : '全局生效'}
                      </span>
                      {item.source === 'agent' && (
                        <span style={{ color: 'var(--lg-text-muted)' }}>· 助手自动记住</span>
                      )}
                    </div>
                    <p
                      className="leading-relaxed whitespace-pre-wrap break-words"
                      style={{ color: 'var(--lg-text-secondary)' }}
                    >
                      {item.content}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(item)}
                      className="ea-focus lg-interactive w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer"
                      style={{
                        background: item.pinned ? 'var(--lg-blue-soft)' : '#FFFFFF',
                        borderColor: item.pinned
                          ? 'var(--lg-border-blue)'
                          : 'var(--lg-border-hairline)',
                        color: item.pinned ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                      }}
                      title={item.pinned ? '取消置顶' : '置顶记忆'}
                    >
                      <PushPin size={13} weight={item.pinned ? 'fill' : 'regular'} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleEnabled(item)}
                      className="ea-focus lg-interactive h-7 px-2 rounded-lg border cursor-pointer font-medium"
                      style={{
                        background: item.enabled ? 'var(--lg-blue-soft)' : '#FFFFFF',
                        borderColor: item.enabled
                          ? 'var(--lg-border-blue)'
                          : 'var(--lg-border-hairline)',
                        color: item.enabled ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                      }}
                    >
                      {item.enabled ? '已启用' : '已停用'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(item)}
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
                      onClick={() => void deleteMemory(item.id)}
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
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
