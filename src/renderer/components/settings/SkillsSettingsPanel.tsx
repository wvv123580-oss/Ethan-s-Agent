import { useShallow } from 'zustand/react/shallow'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowClockwise,
  ArrowSquareOut,
  CaretRight,
  Check,
  DownloadSimple,
  FolderOpen,
  Globe,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  Sparkle,
  Storefront,
  Trash
} from '@phosphor-icons/react'
import {
  SKILL_MARKETPLACE_CATALOG,
  SKILL_MARKETPLACE_CATEGORIES,
  type SkillMarketCategory,
  type SkillMarketItem
} from '../../../shared/marketplace-catalog'
import type { SkillItem } from '../../../shared/types/workspace'
import { useAppStore } from '../../stores/appStore'

export const SkillsSettingsPanel: React.FC = () => {
  const { skills, rules, activeWorkspaceId, workspaces, toggleSkill, saveSkill, deleteSkill, openSkillsDir } = useAppStore(useShallow((state) => ({
    skills: state.skills,
    rules: state.rules,
    activeWorkspaceId: state.activeWorkspaceId,
    workspaces: state.workspaces,
    toggleSkill: state.toggleSkill,
    saveSkill: state.saveSkill,
    deleteSkill: state.deleteSkill,
    openSkillsDir: state.openSkillsDir
  })))

  const [viewMode, setViewMode] = useState<'market' | 'installed'>('market')
  const [marketQuery, setMarketQuery] = useState('')
  const [marketCategory, setMarketCategory] = useState<'全部' | SkillMarketCategory>('全部')
  const [previewMarketId, setPreviewMarketId] = useState<string | null>(null)
  const [installingSlug, setInstallingSlug] = useState<string | null>(null)
  const [liveSkillItems, setLiveSkillItems] = useState<SkillMarketItem[]>(SKILL_MARKETPLACE_CATALOG)
  const [skillLoading, setSkillLoading] = useState(false)
  const [skillSourceLabel, setSkillSourceLabel] = useState('正在连接在线技能商场...')
  const [skillOnline, setSkillOnline] = useState(false)
  const [skillFetchError, setSkillFetchError] = useState<string | undefined>(undefined)
  const [loadedSkillContents, setLoadedSkillContents] = useState<Record<string, string>>({})
  const [loadingContentId, setLoadingContentId] = useState<string | null>(null)

  const loadLiveSkills = useCallback(async (forceRefresh = false) => {
    setSkillLoading(true)
    try {
      const res = await window.api.marketplace.fetchSkills({ forceRefresh })
      setLiveSkillItems(res.items)
      setSkillSourceLabel(res.sourceLabel)
      setSkillOnline(res.online)
      setSkillFetchError(res.error)
    } catch {
      setLiveSkillItems(SKILL_MARKETPLACE_CATALOG)
      setSkillSourceLabel('内置精选（离线兜底）')
      setSkillOnline(false)
    } finally {
      setSkillLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadLiveSkills(false)
  }, [loadLiveSkills])

  const resolveSkillContent = useCallback(
    async (item: SkillMarketItem): Promise<string> => {
      if (item.content.trim()) {
        if (/(?:scripts|references|assets)\/[\w./-]+/i.test(item.content)) throw new Error('此技能需要配套文件，请从来源仓库安装完整目录')
        return item.content
      }
      if (loadedSkillContents[item.id]) return loadedSkillContents[item.id]
      if (!item.rawContentUrl) throw new Error('技能缺少正文来源')
      setLoadingContentId(item.id)
      try {
        const res = await window.api.marketplace.fetchSkillContent(item.rawContentUrl)
        if (!res.ok || !res.content) throw new Error(res.error || '技能下载失败，请重试')
        const text = res.content
        setLoadedSkillContents((prev) => ({ ...prev, [item.id]: text }))
        return text
      } finally {
        setLoadingContentId((prev) => (prev === item.id ? null : prev))
      }
    },
    [loadedSkillContents]
  )

  const [formOpen, setFormOpen] = useState(false)
  const [editingSlug, setEditingSlug] = useState<string | undefined>(undefined)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId)

  const filteredCatalog = useMemo(() => {
    const q = marketQuery.trim().toLowerCase()
    return liveSkillItems.filter((item) => {
      if (marketCategory !== '全部' && item.category !== marketCategory) return false
      if (!q) return true
      return (
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      )
    })
  }, [liveSkillItems, marketQuery, marketCategory])

  const openNewForm = (): void => {
    setViewMode('installed')
    setEditingSlug(undefined)
    setName('')
    setDescription('')
    setContent('')
    setFormOpen(true)
  }

  const openEditForm = (sk: SkillItem): void => {
    setViewMode('installed')
    setEditingSlug(sk.slug)
    setName(sk.name)
    setDescription(sk.description)
    setContent(sk.body ?? sk.content)
    setFormOpen(true)
  }

  const handleSave = async (): Promise<void> => {
    if (!name.trim() || !content.trim() || saving) return
    setSaving(true)
    try {
      await saveSkill({
        slug: editingSlug,
        name: name.trim(),
        description: description.trim() || '自定义技能',
        content: content.trim()
      })
      setFormOpen(false)
      setEditingSlug(undefined)
    } finally {
      setSaving(false)
    }
  }

  const handleInstallMarketItem = async (item: SkillMarketItem): Promise<void> => {
    if (installingSlug) return
    setSkillFetchError(undefined)
    setInstallingSlug(item.slug)
    try {
      const fullContent = await resolveSkillContent(item)
      await saveSkill({
        slug: item.slug,
        name: item.name,
        description: item.description,
        content: fullContent
      })
    } catch (error) {
      setSkillFetchError(error instanceof Error ? error.message : String(error))
    } finally {
      setInstallingSlug(null)
    }
  }

  return (
    <div className="max-w-3xl space-y-5 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            技能中心与技能商场
          </h2>
          <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
            在商场一键搜索安装精选技能，或在聊天输入框键入 <code className="ea-mono">/</code> 快速调用。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void openSkillsDir()}
            className="ea-focus lg-interactive h-8 px-3 rounded-lg border font-medium flex items-center gap-1.5 cursor-pointer bg-white hover:bg-zinc-50"
            style={{
              borderColor: 'var(--lg-border-hairline)',
              color: 'var(--lg-text-secondary)'
            }}
          >
            <FolderOpen size={13} aria-hidden="true" />
            <span>技能目录</span>
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={13} weight="bold" aria-hidden="true" />
            <span>新建技能</span>
          </button>
        </div>
      </div>

      {/* Segmented Switcher: Marketplace vs Installed */}
      <div
        className="inline-flex items-center p-1 rounded-xl border gap-1"
        style={{
          background: 'var(--lg-content-subtle)',
          borderColor: 'var(--lg-border-hairline)'
        }}
      >
        <button
          type="button"
          onClick={() => setViewMode('market')}
          className="ea-focus lg-interactive h-7 px-3 rounded-lg flex items-center gap-1.5 font-medium cursor-pointer"
          style={{
            background: viewMode === 'market' ? '#FFFFFF' : 'transparent',
            color: viewMode === 'market' ? '#111111' : 'var(--lg-text-muted)',
            boxShadow: viewMode === 'market' ? 'var(--lg-shadow-xs)' : undefined
          }}
        >
          <Storefront size={13} aria-hidden="true" />
          <span>在线技能商场 ({liveSkillItems.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode('installed')}
          className="ea-focus lg-interactive h-7 px-3 rounded-lg flex items-center gap-1.5 font-medium cursor-pointer"
          style={{
            background: viewMode === 'installed' ? '#FFFFFF' : 'transparent',
            color: viewMode === 'installed' ? '#111111' : 'var(--lg-text-muted)',
            boxShadow: viewMode === 'installed' ? 'var(--lg-shadow-xs)' : undefined
          }}
        >
          <Sparkle size={13} aria-hidden="true" />
          <span>我的技能 ({skills.length})</span>
        </button>
      </div>

      {/* MARKETPLACE VIEW */}
      {viewMode === 'market' && (
        <div className="space-y-4">
          {/* Search & Category Filters */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0" style={{ color: 'var(--lg-text-muted)' }}>
                <Globe
                  size={13}
                  style={{ color: skillOnline ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
                  className="shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">
                  {skillLoading ? '正在实时拉取在线技能仓库...' : `实时来源：${skillSourceLabel}`}
                </span>
                {skillFetchError && !skillLoading && (
                  <span style={{ color: 'var(--lg-warning)' }}>· {skillFetchError}</span>
                )}
              </div>
              <button
                type="button"
                disabled={skillLoading}
                onClick={() => void loadLiveSkills(true)}
                className="ea-focus inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-white hover:bg-zinc-50 cursor-pointer disabled:opacity-50 shrink-0"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-secondary)' }}
              >
                <ArrowClockwise size={11} className={skillLoading ? 'animate-spin' : ''} aria-hidden="true" />
                <span>刷新在线列表</span>
              </button>
            </div>

            <div
              className="flex items-center gap-2 h-9 px-3 rounded-xl border bg-white"
              style={{ borderColor: 'var(--lg-border-hairline)' }}
            >
              <MagnifyingGlass size={14} style={{ color: 'var(--lg-text-muted)' }} aria-hidden="true" />
              <input
                type="text"
                value={marketQuery}
                onChange={(e) => setMarketQuery(e.target.value)}
                placeholder="实时搜索在线开源技能（如：pdf、docx、frontend、mcp、design）..."
                className="w-full bg-transparent focus:outline-none text-xs"
                style={{ color: 'var(--lg-text-primary)' }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {SKILL_MARKETPLACE_CATEGORIES.map((cat) => {
                const active = marketCategory === cat
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setMarketCategory(cat)}
                    className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border font-medium cursor-pointer"
                    style={{
                      background: active ? '#111111' : '#FFFFFF',
                      borderColor: active ? '#111111' : 'var(--lg-border-hairline)',
                      color: active ? '#FFFFFF' : 'var(--lg-text-secondary)'
                    }}
                  >
                    {cat}
                  </button>
                )
              })}
            </div>
          </div>

          {filteredCatalog.length === 0 ? (
            <div
              className="rounded-xl border p-8 text-center"
              style={{
                background: 'var(--lg-content-subtle)',
                borderColor: 'var(--lg-border-hairline)',
                color: 'var(--lg-text-muted)'
              }}
            >
              没有找到匹配的技能，试试其他关键词或点击右上角「新建技能」自定义。
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredCatalog.map((item) => {
                const installedSkill = skills.find(
                  (s) => s.scope === 'global' && (s.slug === item.slug || s.name === item.name)
                )
                const busy = installingSlug === item.slug
                const previewing = previewMarketId === item.id

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border bg-white p-3.5 flex flex-col justify-between gap-3"
                    style={{ borderColor: 'var(--lg-border-hairline)' }}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div
                            className="font-semibold text-sm flex items-center gap-1.5"
                            style={{ color: 'var(--lg-text-primary)' }}
                          >
                            <Sparkle size={13} style={{ color: 'var(--lg-blue)' }} aria-hidden="true" />
                            <span className="truncate">{item.name}</span>
                          </div>
                          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
                            {item.category} · {item.author}
                          </div>
                        </div>

                        {installedSkill ? (
                          <button
                            type="button"
                            onClick={() => void deleteSkill(installedSkill.id)}
                            className="ea-focus lg-interactive shrink-0 h-7 px-2.5 rounded-lg border font-medium cursor-pointer"
                            style={{
                              background: 'var(--lg-blue-soft)',
                              borderColor: 'var(--lg-border-blue)',
                              color: 'var(--lg-blue)'
                            }}
                            title="点击卸载该技能"
                          >
                            <span className="inline-flex items-center gap-1">
                              <Check size={11} weight="bold" aria-hidden="true" />
                              已安装
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleInstallMarketItem(item)}
                            className="ea-focus lg-blue-btn shrink-0 h-7 px-2.5 rounded-lg font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <DownloadSimple size={12} weight="bold" aria-hidden="true" />
                            <span>{busy ? '安装中...' : '安装'}</span>
                          </button>
                        )}
                      </div>

                      <p className="leading-relaxed" style={{ color: 'var(--lg-text-secondary)' }}>
                        {item.description}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                        <div className="flex flex-wrap gap-1">
                          {item.tags.map((tag) => (
                            <span
                              key={tag}
                              className="px-1.5 py-0.5 rounded text-[11px]"
                              style={{
                                background: 'var(--lg-content-subtle)',
                                color: 'var(--lg-text-muted)'
                              }}
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          {item.sourceUrl && (
                            <button
                              type="button"
                              onClick={() => void window.api.shell.openExternal(item.sourceUrl!)}
                              className="cursor-pointer hover:underline text-[11px] inline-flex items-center gap-0.5"
                              style={{ color: 'var(--lg-text-muted)' }}
                              title="在浏览器查看技能源码仓库"
                            >
                              <ArrowSquareOut size={11} aria-hidden="true" />
                              <span>源码</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (previewing) {
                                setPreviewMarketId(null)
                              } else {
                                setPreviewMarketId(item.id)
                                void resolveSkillContent(item).catch((error) => {
                                  setSkillFetchError(error instanceof Error ? error.message : String(error))
                                })
                              }
                            }}
                            className="cursor-pointer hover:underline text-[11px]"
                            style={{ color: 'var(--lg-text-muted)' }}
                          >
                            {previewing ? '收起预览' : '预览指令'}
                          </button>
                        </div>
                      </div>

                      {previewing && (
                        <div
                          className="mt-2 p-2.5 rounded-lg border whitespace-pre-wrap leading-relaxed text-[11px] max-h-56 overflow-y-auto ea-scroll"
                          style={{
                            background: 'var(--lg-content-subtle)',
                            borderColor: 'var(--lg-border-hairline)',
                            color: 'var(--lg-text-secondary)'
                          }}
                        >
                          {loadingContentId === item.id
                            ? '正在实时拉取 SKILL.md 内容...'
                            : item.content || loadedSkillContents[item.id] || '暂无详细指令内容'}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* INSTALLED VIEW */}
      {viewMode === 'installed' && (
        <div className="space-y-4">
          {/* Create / Edit Form */}
          {formOpen && (
            <div
              className="lg-panel-enter rounded-xl border p-4 space-y-3 bg-white"
              style={{ borderColor: '#111111' }}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                  {editingSlug ? '编辑全局技能' : '新建全局技能'}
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
                    技能名称
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：合同风险审阅"
                    className="ea-focus w-full h-9 px-3 rounded-lg border bg-white"
                    style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                    一句话说明
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="简要说明这个技能适合什么时候用"
                    className="ea-focus w-full h-9 px-3 rounded-lg border bg-white"
                    style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                  技能指令正文
                </label>
                <textarea
                  rows={5}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="写下希望助手遵循的步骤、格式要求或注意事项..."
                  className="ea-focus w-full p-2.5 rounded-lg border resize-y bg-white leading-relaxed"
                  style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!name.trim() || !content.trim() || saving}
                  onClick={() => void handleSave()}
                  className="ea-focus lg-blue-btn h-8 px-4 rounded-lg font-medium cursor-pointer disabled:opacity-40"
                >
                  {saving ? '保存中...' : '保存技能'}
                </button>
              </div>
            </div>
          )}

          {skills.length === 0 ? (
            <div
              className="rounded-xl border p-6 text-center space-y-2"
              style={{
                background: 'var(--lg-content-subtle)',
                borderColor: 'var(--lg-border-hairline)',
                color: 'var(--lg-text-muted)'
              }}
            >
              <div>暂未安装技能，可前往「技能商场」一键安装或点击「新建技能」。</div>
              <button
                type="button"
                onClick={() => setViewMode('market')}
                className="cursor-pointer font-medium hover:underline"
                style={{ color: 'var(--lg-blue)' }}
              >
                去逛技能商场 →
              </button>
            </div>
          ) : (
            <div className="lg-stagger space-y-2">
              {skills.map((sk) => {
                const expanded = expandedId === sk.id
                return (
                  <div
                    key={sk.id}
                    className="rounded-xl border bg-white overflow-hidden"
                    style={{ borderColor: 'var(--lg-border-hairline)' }}
                  >
                    <div className="p-3.5 flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-sm" style={{ color: 'var(--lg-text-primary)' }}>
                            {sk.name}
                          </span>
                          <span
                            className="px-2 py-0.5 rounded-md border"
                            style={{
                              background: sk.scope === 'workspace' ? 'var(--lg-blue-soft)' : 'var(--lg-content-subtle)',
                              borderColor: sk.scope === 'workspace' ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)',
                              color: sk.scope === 'workspace' ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                            }}
                          >
                            {sk.scope === 'workspace'
                              ? `项目技能 (${activeWs?.name ?? '当前目录'})`
                              : '全局技能'}
                          </span>
                        </div>
                        <div style={{ color: 'var(--lg-text-muted)' }}>{sk.description}</div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setExpandedId(expanded ? null : sk.id)}
                          className="ea-focus lg-interactive h-7 px-2 rounded-lg border flex items-center gap-1 cursor-pointer bg-white hover:bg-zinc-50"
                          style={{
                            borderColor: 'var(--lg-border-hairline)',
                            color: 'var(--lg-text-secondary)'
                          }}
                        >
                          <CaretRight
                            size={11}
                            className={`transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`}
                            aria-hidden="true"
                          />
                          <span>内容</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void toggleSkill(sk.id, !sk.enabled)}
                          className="ea-focus lg-interactive h-7 px-2.5 rounded-lg border cursor-pointer font-medium"
                          style={{
                            background: sk.enabled ? 'var(--lg-blue-soft)' : '#FFFFFF',
                            borderColor: sk.enabled
                              ? 'var(--lg-border-blue)'
                              : 'var(--lg-border-hairline)',
                            color: sk.enabled ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
                          }}
                        >
                          {sk.enabled ? '已开启' : '已关闭'}
                        </button>

                        {sk.editable && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(sk)}
                              className="ea-focus lg-interactive w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer bg-white hover:bg-zinc-50"
                              style={{
                                borderColor: 'var(--lg-border-hairline)',
                                color: 'var(--lg-text-secondary)'
                              }}
                              title="编辑技能"
                            >
                              <PencilSimple size={13} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteSkill(sk.id)}
                              className="ea-focus lg-interactive w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer bg-white hover:bg-red-50"
                              style={{
                                borderColor: 'var(--lg-border-hairline)',
                                color: 'var(--lg-danger)'
                              }}
                              title="删除技能"
                            >
                              <Trash size={13} aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="lg-accordion" data-open={expanded}>
                      <div className="lg-accordion-inner">
                        <div
                          className="px-3.5 pb-3.5 pt-2 border-t whitespace-pre-wrap leading-relaxed"
                          style={{
                            borderColor: 'var(--lg-border-hairline)',
                            background: 'var(--lg-content-subtle)',
                            color: 'var(--lg-text-secondary)'
                          }}
                        >
                          {sk.body ?? sk.content}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Project Rules (AGENTS.md) */}
          <div
            className="rounded-xl border p-4 space-y-2.5 bg-white"
            style={{ borderColor: 'var(--lg-border-hairline)' }}
          >
            <div className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
              项目与全局规则说明 ({rules.length})
            </div>
            {rules.length === 0 ? (
              <div style={{ color: 'var(--lg-text-muted)' }}>
                在绑定文件夹根目录放入 <code className="ea-mono">AGENTS.md</code> 后，助手会自动遵循其中的规范。
              </div>
            ) : (
              <div className="space-y-1.5">
                {rules.map((r) => (
                  <div
                    key={r.id}
                    className="p-2.5 rounded-lg border flex items-center justify-between"
                    style={{
                      background: 'var(--lg-content-subtle)',
                      borderColor: 'var(--lg-border-hairline)'
                    }}
                  >
                    <span className="ea-mono">{r.name}</span>
                    <span style={{ color: 'var(--lg-blue)' }}>已自动生效</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
