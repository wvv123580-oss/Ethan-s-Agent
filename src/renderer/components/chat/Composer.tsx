import { useShallow } from 'zustand/react/shallow'
import { clearSubmittedDraft, getDraft, loadDraft, updateDraft, useDrafts, type ComposerDraft } from '../../stores/drafts'
import { applySlashSelection, slashAtCaret, standaloneSlash } from '../../utils/slash-input'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUUpLeft,
  At,
  CaretDown,
  FileText,
  FolderOpen,
  FolderSimple,
  Image as ImageIcon,
  LockSimple,
  MagicWand,
  Plus,
  Sparkle,
  Stop,
  TerminalWindow,
  X
} from '@phosphor-icons/react'
import type { AcpSlashCommand } from '../../../shared/types/acp'
import type { ImageContentBlock } from '../../../shared/types/provider'
import { useAppStore } from '../../stores/appStore'
import { isRunBusy } from '../../stores/run-state'

function readFileAsImageBlock(file: File): Promise<ImageContentBlock> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const commaIdx = result.indexOf(',')
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result
      resolve({
        type: 'image',
        mimeType: file.type || 'image/png',
        base64,
        name: file.name
      })
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

const API_THINKING_OPTIONS = [
  { value: 'auto', label: '自动' },
  { value: 'low', label: '轻度' },
  { value: 'medium', label: '均衡' },
  { value: 'high', label: '深度' },
  { value: 'max', label: '极致' },
  { value: 'off', label: '关闭' }
]

const LOCAL_COMMANDS: AcpSlashCommand[] = [
  { name: 'compact', description: '精简模型上下文并保留聊天记录', acceptsArguments: false }
]

function friendlyThinkingLabel(val?: string): string {
  if (!val || val === 'auto') return '自动'
  const found = API_THINKING_OPTIONS.find((o) => o.value === val)
  return found ? found.label : val
}

export const Composer: React.FC = () => {
  const {
    activeWorkspaceId,
    workspaces,
    activeSession,
    providers,
    skills,
    acpState,
    codexAcpState,
    agentStatus,
    compactNotice,
    toastNotice,
    sendMessage,
    abortActiveRun,
    switchModel,
    setAcpModel,
    setThinkingLevel,
    setSettingsOpen,
    cyclePermissionMode,
    compactContext,
    bindFolderToActiveSession,
    setActiveSessionWorkspace,
    unbindActiveSessionWorkspace,
    showToast
  } = useAppStore(useShallow((state) => ({
    activeWorkspaceId: state.activeWorkspaceId,
    workspaces: state.workspaces,
    activeSession: state.activeSession,
    providers: state.providers,
    skills: state.skills,
    acpState: state.acpState,
    codexAcpState: state.codexAcpState,
    agentStatus: state.agentStatus,
    compactNotice: state.compactNotice,
    toastNotice: state.toastNotice,
    sendMessage: state.sendMessage,
    abortActiveRun: state.abortActiveRun,
    switchModel: state.switchModel,
    setAcpModel: state.setAcpModel,
    setThinkingLevel: state.setThinkingLevel,
    setSettingsOpen: state.setSettingsOpen,
    cyclePermissionMode: state.cyclePermissionMode,
    compactContext: state.compactContext,
    bindFolderToActiveSession: state.bindFolderToActiveSession,
    setActiveSessionWorkspace: state.setActiveSessionWorkspace,
    unbindActiveSessionWorkspace: state.unbindActiveSessionWorkspace,
    showToast: state.showToast
  })))

  const draftId = activeSession?.id ?? 'general'
  const savedDraft = useDrafts((state) => state.drafts[draftId])
  const draft = savedDraft ?? getDraft(draftId)
  const text = draft.text
  const attachedFiles = draft.workspaceId === activeWorkspaceId ? draft.files : []
  const attachedImages = draft.images
  const attachedSkillIds = draft.skills
  useEffect(() => loadDraft(draftId), [draftId])

  function setField<K extends keyof ComposerDraft>(key: K, value: React.SetStateAction<ComposerDraft[K]>): void {
    updateDraft(draftId, (previous) => {
      const current = key === 'files' && previous.workspaceId !== activeWorkspaceId
        ? { ...previous, files: [], workspaceId: activeWorkspaceId }
        : previous
      return { ...current, [key]: typeof value === 'function' ? (value as (old: ComposerDraft[K]) => ComposerDraft[K])(current[key]) : value }
    })
  }
  const setText = (value: React.SetStateAction<string>) => setField('text', value)
  const setAttachedFiles = (value: React.SetStateAction<string[]>) => setField('files', value)
  const setAttachedImages = (value: React.SetStateAction<ImageContentBlock[]>) => setField('images', value)
  const setAttachedSkillIds = (value: React.SetStateAction<string[]>) => setField('skills', value)
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false)
  const [modelPopoverMounted, setModelPopoverMounted] = useState(false)
  const [thinkingPopoverOpen, setThinkingPopoverOpen] = useState(false)
  const [thinkingPopoverMounted, setThinkingPopoverMounted] = useState(false)
  const [workspacePopoverOpen, setWorkspacePopoverOpen] = useState(false)
  const [workspacePopoverMounted, setWorkspacePopoverMounted] = useState(false)
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const [plusMenuMounted, setPlusMenuMounted] = useState(false)
  const [enhancingPrompt, setEnhancingPrompt] = useState(false)
  const [enhanceUndoByDraft, setEnhanceUndoByDraft] = useState<Record<string, string[]>>({})
  const [queuedSteerByDraft, setQueuedSteerByDraft] = useState<
    Record<string, { text: string; files: string[]; images: ImageContentBlock[]; skills: string[] } | null>
  >({})
  const prevBusyRef = useRef(false)
  const activeEnhanceRef = useRef<{
    requestId: string
    draftId: string
    originalText: string
  } | null>(null)
  const [atPopoverOpen, setAtPopoverOpen] = useState(false)
  const [atPopoverMounted, setAtPopoverMounted] = useState(false)
  const [atMatches, setAtMatches] = useState<string[]>([])
  const [atSelectedIdx, setAtSelectedIdx] = useState(0)
  const [slashPopoverOpen, setSlashPopoverOpen] = useState(false)
  const [slashPopoverMounted, setSlashPopoverMounted] = useState(false)
  const [slashQuery, setSlashQuery] = useState('')
  const [slashSelectedIdx, setSlashSelectedIdx] = useState(0)
  const [sessionCommands, setSessionCommands] = useState<AcpSlashCommand[]>([])
  const [commandsLoading, setCommandsLoading] = useState(false)
  const [commandLoadFailed, setCommandLoadFailed] = useState(false)
  const [compacting, setCompacting] = useState(false)

  useEffect(() => {
    if (plusMenuOpen) {
      setPlusMenuMounted(true)
      return undefined
    }
    if (plusMenuMounted) {
      const timer = setTimeout(() => setPlusMenuMounted(false), 150)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [plusMenuOpen, plusMenuMounted])

  useEffect(() => {
    if (workspacePopoverOpen) {
      setWorkspacePopoverMounted(true)
      return undefined
    }
    if (workspacePopoverMounted) {
      const timer = setTimeout(() => setWorkspacePopoverMounted(false), 150)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [workspacePopoverOpen, workspacePopoverMounted])

  useEffect(() => {
    if (thinkingPopoverOpen) {
      setThinkingPopoverMounted(true)
      return undefined
    }
    if (thinkingPopoverMounted) {
      const timer = setTimeout(() => setThinkingPopoverMounted(false), 150)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [thinkingPopoverOpen, thinkingPopoverMounted])

  const containerRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Auto-grow textarea cleanly from 2 lines (~48px) up to 260px with no visible scrollbar
  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    const nextHeight = Math.min(260, Math.max(48, el.scrollHeight))
    el.style.height = `${nextHeight}px`
  }, [text])

  const closeAllPopovers = (): void => {
    setModelPopoverOpen(false)
    setAtPopoverOpen(false)
    setSlashPopoverOpen(false)
    setThinkingPopoverOpen(false)
    setWorkspacePopoverOpen(false)
    setPlusMenuOpen(false)
  }

  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId)
  const isCodexAcp = activeSession?.engineType === 'codex-acp'
  const isAcp = activeSession?.engineType === 'antigravity-acp' || isCodexAcp
  const engine = activeSession?.engineType
  useEffect(() => {
    if (!slashPopoverOpen || !isAcp) return
    let cancelled = false
    let receivedUpdate = false
    setCommandsLoading(true)
    setCommandLoadFailed(false)
    const unsubscribe = window.api.chat.onStreamEvent((event) => {
      if (event.type === 'acp_available_commands' && event.sessionId === draftId && event.engineType === engine) {
        receivedUpdate = true
        setSessionCommands(event.commands)
        setCommandsLoading(false)
      }
    })
    void window.api.acp.sessionCommands(draftId).then((commands) => {
      if (!cancelled && !receivedUpdate) setSessionCommands(commands)
    }).catch(() => {
      if (!cancelled && !receivedUpdate) {
        setSessionCommands([])
        setCommandLoadFailed(true)
      }
    }).finally(() => {
      if (!cancelled) setCommandsLoading(false)
    })
    return () => { cancelled = true; unsubscribe() }
  }, [draftId, engine, isAcp, slashPopoverOpen])
  const currentAcpState = isCodexAcp ? codexAcpState : acpState
  const isLocked = Boolean(activeSession?.engineLocked || (activeSession?.messages.length ?? 0) > 0)
  const isBusy = isRunBusy(agentStatus)

  useEffect(() => {
    if (modelPopoverOpen) {
      setModelPopoverMounted(true)
      return undefined
    }
    if (modelPopoverMounted) {
      const timer = setTimeout(() => setModelPopoverMounted(false), 150)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [modelPopoverOpen, modelPopoverMounted])

  useEffect(() => {
    if (atPopoverOpen) {
      setAtPopoverMounted(true)
      return undefined
    }
    if (atPopoverMounted) {
      const timer = setTimeout(() => setAtPopoverMounted(false), 150)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [atPopoverOpen, atPopoverMounted])

  useEffect(() => {
    if (slashPopoverOpen) {
      setSlashPopoverMounted(true)
      return undefined
    }
    if (slashPopoverMounted) {
      const timer = setTimeout(() => setSlashPopoverMounted(false), 150)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [slashPopoverOpen, slashPopoverMounted])

  useEffect(() => {
    if (
      !modelPopoverOpen &&
      !atPopoverOpen &&
      !slashPopoverOpen &&
      !thinkingPopoverOpen &&
      !workspacePopoverOpen &&
      !plusMenuOpen
    ) {
      return
    }
    const onMouseDown = (e: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        closeAllPopovers()
      }
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        closeAllPopovers()
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [
    modelPopoverOpen,
    atPopoverOpen,
    slashPopoverOpen,
    thinkingPopoverOpen,
    workspacePopoverOpen,
    plusMenuOpen
  ])

  const loadAtFiles = async (query = ''): Promise<void> => {
    if (!activeWs?.rootPath) {
      setAtMatches([])
      return
    }
    const list = await window.api.workspace.searchFiles(activeWorkspaceId, query)
    setAtMatches(list)
  }

  const handleToggleAt = async (): Promise<void> => {
    const next = !atPopoverOpen
    closeAllPopovers()
    setAtPopoverOpen(next)
    if (next) await loadAtFiles('')
  }

  const handleToggleSlash = (): void => {
    const next = !slashPopoverOpen
    closeAllPopovers()
    setSlashQuery('')
    setSlashPopoverOpen(next)
  }

  const handleTextChange = (val: string, caret: number): void => {
    setText(val)
    const atMatch = val.match(/(?:^|\s)@([^\s]*)$/)
    if (atMatch && activeWs?.rootPath) {
      setAtPopoverOpen(true)
      setAtSelectedIdx(0)
      setSlashPopoverOpen(false)
      void loadAtFiles(atMatch[1])
    } else if (atPopoverOpen) {
      setAtPopoverOpen(false)
    }

    const slashMatch = slashAtCaret(val, caret)
    if (slashMatch) {
      setSlashQuery(slashMatch.query)
      setSlashSelectedIdx(0)
      setSlashPopoverOpen(true)
      setAtPopoverOpen(false)
    } else if (slashPopoverOpen) {
      setSlashPopoverOpen(false)
    }
  }

  const handlePickAtFile = (relPath: string): void => {
    if (!attachedFiles.includes(relPath)) {
      setAttachedFiles((prev) => [...prev, relPath])
    }
    setText((prev) => prev.replace(/(^|\s)@[^\s]*$/, '$1'))
    setAtPopoverOpen(false)
    textareaRef.current?.focus()
  }

  const handlePickSlashSkill = (skillId: string): void => {
    if (!attachedSkillIds.includes(skillId)) {
      setAttachedSkillIds((prev) => [...prev, skillId])
    }
    setText((prev) => applySlashSelection(prev, textareaRef.current?.selectionStart ?? prev.length))
    setSlashPopoverOpen(false)
    textareaRef.current?.focus()
  }

  const handlePickCommand = (command: AcpSlashCommand): void => {
    setText((prev) => applySlashSelection(prev, textareaRef.current?.selectionStart ?? prev.length, command.name, !command.acceptsArguments))
    setSlashPopoverOpen(false)
    textareaRef.current?.focus()
  }

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>): Promise<void> => {
    const items = [...(e.clipboardData?.items ?? [])]
    const imgs = items.filter((item) => item.type.startsWith('image/'))
    if (imgs.length === 0) return
    e.preventDefault()
    for (const item of imgs) {
      const f = item.getAsFile()
      if (f) {
        const block = await readFileAsImageBlock(f)
        setAttachedImages((prev) => [...prev, block])
      }
    }
  }

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>): Promise<void> => {
    e.preventDefault()
    const files = [...(e.dataTransfer?.files ?? [])]
    for (const f of files) {
      if (f.type.startsWith('image/')) {
        const block = await readFileAsImageBlock(f)
        setAttachedImages((prev) => [...prev, block])
      }
    }
  }

  const resetEnhanceUndo = (targetDraftId: string): void => {
    setEnhanceUndoByDraft((prev) =>
      prev[targetDraftId]?.length ? { ...prev, [targetDraftId]: [] } : prev
    )
  }

  // Clear undo stack automatically if user manually empties the composer while not streaming enhance
  useEffect(() => {
    if (!enhancingPrompt && !text.trim() && (enhanceUndoByDraft[draftId]?.length ?? 0) > 0) {
      resetEnhanceUndo(draftId)
    }
  }, [draftId, text, enhancingPrompt, enhanceUndoByDraft])

  const queuedSteer = queuedSteerByDraft[draftId] ?? null

  // Auto-dispatch queued steer follow-up as soon as the active run completes cleanly
  useEffect(() => {
    const wasBusy = prevBusyRef.current
    prevBusyRef.current = isBusy
    if (wasBusy && !isBusy && queuedSteer && agentStatus === 'idle') {
      const pending = queuedSteer
      setQueuedSteerByDraft((prev) => ({ ...prev, [draftId]: null }))
      void sendMessage(pending.text, {
        files: pending.files,
        images: pending.images,
        skills: pending.skills
      })
    }
  }, [isBusy, agentStatus, queuedSteer, draftId, sendMessage])

  const handleSend = async (): Promise<void> => {
    if (compacting || enhancingPrompt) return
    if (
      !text.trim() &&
      attachedFiles.length === 0 &&
      attachedImages.length === 0 &&
      attachedSkillIds.length === 0
    ) {
      return
    }
    const payloadText = text.trim() || '请按已选择的技能或附件帮我处理'
    const submitted = getDraft(draftId)
    const submittedUndo = enhanceUndoByDraft[draftId] ?? []
    setAtPopoverOpen(false)
    setSlashPopoverOpen(false)

    // Steer Queue: when Agent is mid-run, queue the follow-up message to auto-send right after this turn
    if (isBusy) {
      setQueuedSteerByDraft((prev) => ({
        ...prev,
        [draftId]: {
          text: payloadText,
          files: [...attachedFiles],
          images: [...attachedImages],
          skills: [...attachedSkillIds]
        }
      }))
      clearSubmittedDraft(draftId, submitted)
      resetEnhanceUndo(draftId)
      showToast('已加入插话队列，当前轮次完成后自动发送', 2200)
      return
    }

    // Optimistically clear composer & reset undo so slash commands and normal sends feel instant;
    // restore if send is rejected before dispatch.
    clearSubmittedDraft(draftId, submitted)
    resetEnhanceUndo(draftId)

    const restoreOnReject = (): void => {
      updateDraft(draftId, (cur) => (cur.text ? cur : submitted))
      if (submittedUndo.length > 0) {
        setEnhanceUndoByDraft((prev) => ({ ...prev, [draftId]: submittedUndo }))
      }
    }

    const standalone = standaloneSlash(payloadText, isAcp ? sessionCommands : LOCAL_COMMANDS, isAcp)
    if (standalone) {
      if (!isAcp) setCompacting(true)
      try {
        const accepted = await (isAcp
          ? sendMessage(
              standalone.remainingText,
              { files: attachedFiles, images: attachedImages, skills: attachedSkillIds },
              standalone.command
            )
          : compactContext())
        if (!accepted) {
          restoreOnReject()
        } else if (!isAcp && (standalone.remainingText || attachedFiles.length || attachedImages.length || attachedSkillIds.length)) {
          await sendMessage(standalone.remainingText || '请处理所选附件与技能', {
            files: attachedFiles,
            images: attachedImages,
            skills: attachedSkillIds
          })
        }
      } finally {
        if (!isAcp) setCompacting(false)
      }
      return
    }
    const ok = await sendMessage(payloadText, {
      files: attachedFiles,
      images: attachedImages,
      skills: attachedSkillIds
    })
    if (!ok) {
      restoreOnReject()
    }
  }

  const activeProvider = providers.find((p) => p.id === activeSession?.providerId)
  const activeModel = activeProvider?.models.find((m) => m.id === activeSession?.modelId)
  const acpModelOpt = currentAcpState?.configOptions.find(
    (o) => o.category === 'model' || o.id === 'model'
  )
  const acpThoughtOpt = currentAcpState?.configOptions.find(
    (o) =>
      o.category === 'thought_level' ||
      o.id === 'thought_level' ||
      o.id === 'reasoning_effort' ||
      o.id === 'effort'
  )

  const apiThinkingSupported =
    activeModel?.capabilities.thinkingOverride === 'force_on'
      ? true
      : activeModel?.capabilities.thinkingOverride === 'force_off'
        ? false
        : Boolean(activeModel?.capabilities.thinking)

  const thinkingAvailable = isAcp
    ? Boolean(acpThoughtOpt && acpThoughtOpt.options.length > 0)
    : apiThinkingSupported

  const enhanceUndoStack = enhanceUndoByDraft[draftId] ?? []
  const canUndoEnhance = enhanceUndoStack.length > 0 && !enhancingPrompt

  const handleUndoEnhance = (): void => {
    if (!canUndoEnhance) return
    const previous = enhanceUndoStack[enhanceUndoStack.length - 1]
    setEnhanceUndoByDraft((prev) => {
      const nextStack = (prev[draftId] ?? []).slice(0, -1)
      return { ...prev, [draftId]: nextStack }
    })
    updateDraft(draftId, (d) => ({ ...d, text: previous }))
    textareaRef.current?.focus()
    showToast('已撤回提示词优化', 1800)
  }

  const handleCancelEnhance = (): void => {
    const active = activeEnhanceRef.current
    if (!active) return
    void window.api.chat.cancelEnhancePrompt(active.requestId)
  }

  const handleEnhancePrompt = async (): Promise<void> => {
    if (enhancingPrompt) {
      handleCancelEnhance()
      return
    }
    if (isBusy) return
    if (!text.trim()) {
      showToast('请先输入提示词内容，再点击润色优化', 2200)
      textareaRef.current?.focus()
      return
    }
    const targetDraftId = draftId
    const originalText = text
    const requestId = `enh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    activeEnhanceRef.current = { requestId, draftId: targetDraftId, originalText }
    setEnhancingPrompt(true)

    let streamedText = ''
    let receivedAnyDelta = false
    const unsubscribe = window.api.chat.onEnhancePromptStream?.((ev) => {
      if (ev.requestId !== requestId) return
      if (ev.delta) {
        receivedAnyDelta = true
        streamedText += ev.delta
        updateDraft(targetDraftId, (d) => ({ ...d, text: streamedText }))
      }
    })

    try {
      const res = await window.api.chat.enhancePrompt(originalText, activeSession?.id, requestId)
      if (res?.aborted) {
        updateDraft(targetDraftId, (d) => ({ ...d, text: originalText }))
        showToast('已取消提示词优化并还原原文', 2000)
        return
      }
      const finalText = (res?.text || streamedText).trim()
      if (res?.ok && finalText) {
        updateDraft(targetDraftId, (d) => ({ ...d, text: finalText }))
        setEnhanceUndoByDraft((prev) => {
          const stack = prev[targetDraftId] ?? []
          const next = [...stack, originalText].slice(-10)
          return { ...prev, [targetDraftId]: next }
        })
        textareaRef.current?.focus()
        showToast(
          res.mode === 'ai'
            ? `已由 ${res.modelLabel || 'AI 模型'} 优化提示词（可点「撤回优化」还原）`
            : '已按本地模板优化（配置 DeepSeek API 后自动启用流式 AI 优化）',
          2800
        )
      } else {
        if (receivedAnyDelta) updateDraft(targetDraftId, (d) => ({ ...d, text: originalText }))
        showToast('提示词优化未返回新内容，已保留原文', 2200)
      }
    } catch {
      updateDraft(targetDraftId, (d) => ({ ...d, text: originalText }))
      showToast('提示词优化失败，已保留原文', 2400)
    } finally {
      unsubscribe?.()
      if (activeEnhanceRef.current?.requestId === requestId) {
        activeEnhanceRef.current = null
      }
      setEnhancingPrompt(false)
    }
  }

  const permLabel =
    activeSession?.permissionMode === 'ask'
      ? '每次确认'
      : activeSession?.permissionMode === 'auto'
        ? '自动执行'
        : '操作前询问'

  const permShortLabel =
    activeSession?.permissionMode === 'ask'
      ? '确认'
      : activeSession?.permissionMode === 'auto'
        ? '自动'
        : '询问'

  const permDotColor =
    activeSession?.permissionMode === 'auto'
      ? 'var(--lg-blue)'
      : activeSession?.permissionMode === 'ask'
        ? '#71717A'
        : '#111111'

  const acpCurrentVal = activeSession?.modelId || acpModelOpt?.currentValue
  const modelLabel = isAcp
    ? acpModelOpt?.options.find((o) => o.value === acpCurrentVal)?.name ||
      acpCurrentVal ||
      '自动选择模型'
    : activeModel?.name || activeSession?.modelId || '选择模型'

  const allApiModels = providers
    .filter((p) => p.enabled)
    .flatMap((p) => p.models.filter((m) => m.enabled).map((m) => ({ provider: p, model: m })))

  const contextWindow = isAcp
    ? currentAcpState?.contextUsage?.size || 1048576
    : activeModel?.contextWindow ?? 128000
  const estimatedTokens = isAcp
    ? currentAcpState?.contextUsage?.used ?? activeSession?.estimatedTokens ?? 0
    : activeSession?.estimatedTokens ?? 0
  const contextPercent = Math.min(
    100,
    Math.round((estimatedTokens / Math.max(1, contextWindow)) * 100)
  )
  const showContextGauge = estimatedTokens > 0
  const hasDraftContent =
    text.trim().length > 0 ||
    attachedFiles.length > 0 ||
    attachedImages.length > 0 ||
    attachedSkillIds.length > 0

  const recentFolderWorkspaces = workspaces.filter((w) => Boolean(w.rootPath))
  const acpSlashCommands: AcpSlashCommand[] = isAcp
    ? sessionCommands
    : LOCAL_COMMANDS
  const standaloneDraft = standaloneSlash(text, acpSlashCommands, isAcp)
  const filteredAcpCommands = acpSlashCommands.filter((cmd) => {
    const q = slashQuery.trim().toLowerCase()
    if (!q) return true
    return (
      cmd.name.toLowerCase().includes(q) ||
      (cmd.description ?? '').toLowerCase().includes(q)
    )
  })
  const enabledSkills = skills.filter((s) => s.enabled)
  const filteredSlashSkills = enabledSkills.filter((s) => {
    const q = slashQuery.trim().toLowerCase()
    if (!q) return true
    return (
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      (s.slug ?? '').toLowerCase().includes(q)
    )
  })

  const combinedSlashEntries: Array<
    | { kind: 'acp'; cmd: AcpSlashCommand }
    | { kind: 'skill'; id: string }
  > = [
    ...filteredAcpCommands.map((cmd) => ({ kind: 'acp' as const, cmd })),
    ...filteredSlashSkills.map((sk) => ({ kind: 'skill' as const, id: sk.id }))
  ]

  return (
    <div className="chat-composer shrink-0">
      <div
        ref={containerRef}
        className="chat-column relative"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => void handleDrop(e)}
      >
        {/* Per-Session Workspace Popover */}
        {workspacePopoverMounted && (
          <div
            className={`lg-popover ${workspacePopoverOpen ? 'lg-popover-enter' : 'lg-popover-exit'} absolute bottom-full left-0 mb-2 w-80 max-h-72 overflow-y-auto ea-scroll rounded-xl p-2 z-40 space-y-1.5 text-xs`}
          >
            <div className="px-2 py-1 flex items-center justify-between" style={{ color: 'var(--lg-text-muted)' }}>
              <span>当前对话专属工作区</span>
              {activeWs?.rootPath && (
                <button
                  type="button"
                  onClick={() => {
                    setWorkspacePopoverOpen(false)
                    void unbindActiveSessionWorkspace()
                  }}
                  className="cursor-pointer hover:underline"
                  style={{ color: 'var(--lg-text-secondary)' }}
                >
                  取消绑定
                </button>
              )}
            </div>

            {activeWs?.rootPath && (
              <div
                className="px-2.5 py-2 rounded-lg border space-y-0.5"
                style={{
                  background: 'var(--lg-blue-soft)',
                  borderColor: 'var(--lg-border-blue)'
                }}
              >
                <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--lg-blue)' }}>
                  <FolderSimple size={13} weight="fill" aria-hidden="true" />
                  <span className="truncate">{activeWs.name}</span>
                </div>
                <div className="ea-mono truncate text-xs" style={{ color: 'var(--lg-text-secondary)' }} title={activeWs.rootPath}>
                  {activeWs.rootPath}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setWorkspacePopoverOpen(false)
                void bindFolderToActiveSession()
              }}
              className="ea-focus lg-blue-btn w-full h-8 px-3 rounded-lg flex items-center justify-center gap-1.5 font-medium cursor-pointer"
            >
              <FolderOpen size={13} aria-hidden="true" />
              <span>{activeWs?.rootPath ? '为本对话更换本地文件夹...' : '为本对话选择本地文件夹...'}</span>
            </button>

            {recentFolderWorkspaces.length > 0 && (
              <div className="pt-1 border-t space-y-0.5" style={{ borderColor: 'var(--lg-border-hairline)' }}>
                <div className="px-2 py-1" style={{ color: 'var(--lg-text-muted)' }}>
                  最近使用过的文件夹（仅绑定到本对话）
                </div>
                {recentFolderWorkspaces.map((ws) => {
                  const selected = ws.id === activeWorkspaceId
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => {
                        setWorkspacePopoverOpen(false)
                        void setActiveSessionWorkspace(ws.id)
                      }}
                      className="ea-focus lg-interactive w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 cursor-pointer hover:bg-zinc-100"
                      style={{
                        background: selected ? 'var(--lg-content-subtle)' : 'transparent',
                        color: selected ? '#111111' : 'var(--lg-text-secondary)'
                      }}
                      title={ws.rootPath ?? undefined}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <FolderSimple
                          size={13}
                          style={{ color: selected ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
                          aria-hidden="true"
                        />
                        <span className="truncate font-medium">{ws.name}</span>
                      </span>
                      {selected && (
                        <span className="text-xs shrink-0" style={{ color: 'var(--lg-blue)' }}>
                          当前
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
        {/* @ File Autocomplete Popover */}
        {atPopoverMounted && (
          <div
            className={`lg-popover ${atPopoverOpen ? 'lg-popover-enter' : 'lg-popover-exit'} absolute bottom-full left-0 mb-2 w-80 max-h-60 overflow-y-auto ea-scroll rounded-xl p-1.5 z-40`}
          >
            <div className="px-2.5 py-1 text-xs font-medium" style={{ color: 'var(--lg-text-muted)' }}>
              {activeWs?.rootPath ? '引用文件夹中的文件' : '尚未打开本地文件夹'}
            </div>
            {atMatches.length === 0 ? (
              <div className="px-2.5 py-2 text-xs" style={{ color: 'var(--lg-text-muted)' }}>
                {activeWs?.rootPath ? '未找到匹配文件' : '可先在左侧打开本地文件夹'}
              </div>
            ) : (
              atMatches.map((rel, idx) => {
                const active = idx === atSelectedIdx
                return (
                  <button
                    key={rel}
                    type="button"
                    onMouseEnter={() => setAtSelectedIdx(idx)}
                    onClick={() => handlePickAtFile(rel)}
                    className="ea-focus lg-interactive w-full text-left px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-xs cursor-pointer"
                    style={{
                      background: active ? 'var(--lg-blue-soft)' : 'transparent',
                      color: active ? 'var(--lg-blue)' : 'var(--lg-text-primary)'
                    }}
                  >
                    <FileText size={13} style={{ color: 'var(--lg-blue)' }} aria-hidden="true" />
                    <span className="truncate">{rel}</span>
                  </button>
                )
              })
            )}
          </div>
        )}

        {/* / Slash Command & Skill Trigger Popover */}
        {slashPopoverMounted && (
          <div
            className={`lg-popover ${slashPopoverOpen ? 'lg-popover-enter' : 'lg-popover-exit'} absolute bottom-full left-0 mb-2 w-88 max-h-72 overflow-y-auto ea-scroll rounded-xl p-1.5 z-40 space-y-1`}
          >
            {isAcp && (commandsLoading || commandLoadFailed) && (
              <div className="px-2.5 py-2 text-xs" role="status">
                {commandsLoading ? '正在读取此会话的指令…' : '引擎指令暂不可用。重新打开菜单可重试。'}
              </div>
            )}
            {filteredAcpCommands.length > 0 && (
              <div className="space-y-0.5">
                <div
                  className="px-2.5 py-1 text-xs font-medium flex items-center justify-between"
                  style={{ color: 'var(--lg-text-muted)' }}
                >
                  <span>{isAcp ? '引擎指令' : '会话操作'}</span>
                  <span className="text-[11px] ea-mono">↑↓ / Enter</span>
                </div>
                {filteredAcpCommands.map((cmd, idx) => {
                  const isSelected = idx === slashSelectedIdx
                  return (
                    <button
                      key={`acp-${cmd.name}`}
                      type="button"
                      onMouseEnter={() => setSlashSelectedIdx(idx)}
                      onClick={() => handlePickCommand(cmd)}
                      className="ea-focus lg-interactive w-full text-left px-2.5 py-1.5 rounded-lg flex items-start gap-2 text-xs cursor-pointer hover:bg-zinc-100"
                      style={{
                        background: isSelected ? 'var(--lg-blue-soft)' : 'transparent',
                        color: 'var(--lg-text-primary)'
                      }}
                    >
                      <TerminalWindow
                        size={13}
                        className="shrink-0 mt-0.5"
                        style={{ color: 'var(--lg-blue)' }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="ea-mono font-semibold" style={{ color: 'var(--lg-blue)' }}>
                            /{cmd.name}
                          </span>
                          {(cmd.inputHint || !cmd.acceptsArguments) && (
                            <span className="text-[11px] truncate" style={{ color: 'var(--lg-text-muted)' }}>
                              {cmd.inputHint || '无参数'}
                            </span>
                          )}
                        </div>
                        {cmd.description && (
                          <div className="truncate" style={{ color: 'var(--lg-text-muted)' }}>
                            {cmd.description}
                          </div>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}

            <div className={isAcp && filteredAcpCommands.length > 0 ? 'pt-1 border-t space-y-0.5' : 'space-y-0.5'} style={{ borderColor: 'var(--lg-border-hairline)' }}>
              <div className="px-2.5 py-1 text-xs font-medium flex items-center justify-between" style={{ color: 'var(--lg-text-muted)' }}>
                <span>调用技能</span>
                <button
                  type="button"
                  onClick={() => {
                    setSlashPopoverOpen(false)
                    setSettingsOpen(true, 'skills')
                  }}
                  className="cursor-pointer hover:underline"
                  style={{ color: 'var(--lg-blue)' }}
                >
                  管理技能
                </button>
              </div>
              {filteredSlashSkills.length === 0 ? (
                filteredAcpCommands.length === 0 && (
                  <div className="p-2.5 text-xs space-y-2" style={{ color: 'var(--lg-text-muted)' }}>
                    <div>{enabledSkills.length === 0 ? '暂无已启用的技能' : '未找到匹配的指令或技能'}</div>
                    {enabledSkills.length === 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSlashPopoverOpen(false)
                          setSettingsOpen(true, 'skills')
                        }}
                        className="lg-blue-btn h-7 px-3 rounded-lg text-xs font-medium cursor-pointer"
                      >
                        去添加技能模板
                      </button>
                    )}
                  </div>
                )
              ) : (
                filteredSlashSkills.map((sk, sIdx) => {
                  const globalIdx = filteredAcpCommands.length + sIdx
                  const already = attachedSkillIds.includes(sk.id)
                  const isSelected = globalIdx === slashSelectedIdx
                  return (
                    <button
                      key={sk.id}
                      type="button"
                      onMouseEnter={() => setSlashSelectedIdx(globalIdx)}
                      onClick={() => handlePickSlashSkill(sk.id)}
                      className="ea-focus lg-interactive w-full text-left px-2.5 py-1.5 rounded-lg flex items-start gap-2 text-xs cursor-pointer hover:bg-zinc-100"
                      style={{
                        background: isSelected || already ? 'var(--lg-blue-soft)' : 'transparent',
                        color: 'var(--lg-text-primary)'
                      }}
                    >
                      <Sparkle
                        size={13}
                        className="shrink-0 mt-0.5"
                        style={{ color: 'var(--lg-blue)' }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium truncate">{sk.name}</div>
                        <div className="truncate" style={{ color: 'var(--lg-text-muted)' }}>
                          {sk.description}
                        </div>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </div>
        )}

        {/* Branch-Aware Dynamic Model Switcher Popover */}
        {modelPopoverMounted && (
          <div
            className={`lg-popover ${modelPopoverOpen ? 'lg-popover-enter' : 'lg-popover-exit'} absolute bottom-full right-0 mb-2 w-80 max-h-80 overflow-y-auto ea-scroll rounded-xl p-2 z-40 space-y-1`}
          >
            {isAcp ? (
              <>
                <div
                  className="px-2 py-1 text-xs font-medium flex items-center justify-between"
                  style={{ color: 'var(--lg-text-muted)' }}
                >
                  <span>{isCodexAcp ? 'Codex ACP 可用模型' : 'Google 反重力可用模型'}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setModelPopoverOpen(false)
                      setSettingsOpen(true, 'acp')
                    }}
                    className="cursor-pointer hover:underline"
                    style={{ color: 'var(--lg-blue)' }}
                  >
                    管理
                  </button>
                </div>
                {acpModelOpt && acpModelOpt.options.length > 0 ? (
                  acpModelOpt.options.map((opt) => {
                    const selected =
                      (activeSession?.modelId || acpModelOpt.currentValue) === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          void setAcpModel(opt.value)
                          setModelPopoverOpen(false)
                        }}
                        className="ea-focus lg-interactive w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs cursor-pointer hover:bg-zinc-100"
                        style={{
                          background: selected ? 'var(--lg-blue-soft)' : 'transparent',
                          color: selected ? 'var(--lg-blue)' : 'var(--lg-text-primary)'
                        }}
                      >
                        <span className="truncate font-medium">{opt.name}</span>
                      </button>
                    )
                  })
                ) : (
                  <div className="p-2.5 text-xs space-y-2.5" style={{ color: 'var(--lg-text-secondary)' }}>
                    <p>发送首条消息时将自动拉取账号可用模型，或前往设置查看连接状态。</p>
                    <button
                      type="button"
                      onClick={() => {
                        setModelPopoverOpen(false)
                        setSettingsOpen(true, 'acp')
                      }}
                      className="lg-blue-btn h-7 px-3 rounded-lg text-xs font-medium cursor-pointer"
                    >
                      查看连接状态
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <div
                  className="px-2 py-1 text-xs font-medium flex items-center justify-between"
                  style={{ color: 'var(--lg-text-muted)' }}
                >
                  <span>已添加的模型</span>
                  <button
                    type="button"
                    onClick={() => {
                      setModelPopoverOpen(false)
                      setSettingsOpen(true, 'providers')
                    }}
                    className="cursor-pointer hover:underline"
                    style={{ color: 'var(--lg-blue)' }}
                  >
                    添加 / 管理
                  </button>
                </div>
                {allApiModels.length === 0 ? (
                  <div className="p-2.5 text-xs space-y-2.5" style={{ color: 'var(--lg-text-secondary)' }}>
                    <p>填入 API 密钥并保存后，系统会自动为你获取可用模型列表。</p>
                    <button
                      type="button"
                      onClick={() => {
                        setModelPopoverOpen(false)
                        setSettingsOpen(true, 'providers')
                      }}
                      className="lg-blue-btn h-7 px-3 rounded-lg text-xs font-medium cursor-pointer"
                    >
                      去填写 API 密钥
                    </button>
                  </div>
                ) : (
                  providers
                    .filter((p) => p.enabled && p.models.some((m) => m.enabled))
                    .map((p) => (
                      <div key={p.id} className="space-y-0.5">
                        <div
                          className="px-2 pt-1.5 text-xs font-medium flex items-center justify-between"
                          style={{ color: 'var(--lg-text-muted)' }}
                        >
                          <span>{p.name}</span>
                          {!p.hasApiKey && p.requiresApiKey && (
                            <span style={{ color: 'var(--lg-warning)' }}>未填密钥</span>
                          )}
                        </div>
                        {p.models
                          .filter((m) => m.enabled)
                          .map((m) => {
                            const selected =
                              activeSession?.providerId === p.id && activeSession?.modelId === m.id
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  void switchModel(p.id, m.id)
                                  setModelPopoverOpen(false)
                                }}
                                className="ea-focus lg-interactive w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-zinc-100"
                                style={{
                                  background: selected ? 'var(--lg-blue-soft)' : 'transparent'
                                }}
                              >
                                <span
                                  className="truncate font-medium"
                                  style={{ color: selected ? 'var(--lg-blue)' : 'var(--lg-text-primary)' }}
                                >
                                  {m.name}
                                </span>
                                {(m.capabilities.thinking || m.capabilities.thinkingOverride === 'force_on') &&
                                  m.capabilities.thinkingOverride !== 'force_off' && (
                                    <span
                                      className="text-xs shrink-0"
                                      style={{ color: 'var(--lg-blue)' }}
                                    >
                                      深度思考
                                    </span>
                                  )}
                              </button>
                            )
                          })}
                      </div>
                    ))
                )}
              </>
            )}
          </div>
        )}

        {/* Thinking Intensity Popover */}
        {thinkingPopoverMounted && (
          <div
            className={`lg-popover ${thinkingPopoverOpen ? 'lg-popover-enter' : 'lg-popover-exit'} absolute bottom-full right-0 mb-2 w-52 rounded-xl p-1.5 z-40 space-y-0.5 text-xs`}
          >
            <div className="px-2.5 py-1 font-medium" style={{ color: 'var(--lg-text-muted)' }}>
              思考深度
            </div>
            {isAcp && acpThoughtOpt
              ? acpThoughtOpt.options.map((opt) => {
                  const selected =
                    (activeSession?.thinkingLevel === 'auto'
                      ? acpThoughtOpt.currentValue
                      : activeSession?.thinkingLevel) === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        void setThinkingLevel(opt.value)
                        setThinkingPopoverOpen(false)
                      }}
                      className="ea-focus lg-interactive w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between cursor-pointer hover:bg-zinc-100"
                      style={{
                        background: selected ? 'var(--lg-blue-soft)' : 'transparent',
                        color: selected ? 'var(--lg-blue)' : 'var(--lg-text-primary)'
                      }}
                    >
                      <span className="font-medium">{opt.name}</span>
                    </button>
                  )
                })
              : API_THINKING_OPTIONS.map((opt) => {
                  const selected = (activeSession?.thinkingLevel || 'auto') === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        void setThinkingLevel(opt.value)
                        setThinkingPopoverOpen(false)
                      }}
                      className="ea-focus lg-interactive w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between cursor-pointer hover:bg-zinc-100"
                      style={{
                        background: selected ? 'var(--lg-blue-soft)' : 'transparent',
                        color: selected ? 'var(--lg-blue)' : 'var(--lg-text-primary)'
                      }}
                    >
                      <span className="font-medium">{opt.label}</span>
                    </button>
                  )
                })}
          </div>
        )}

        {/* Unified "+" Action Popover */}
        {plusMenuMounted && (
          <div
            className={`lg-popover ${plusMenuOpen ? 'lg-popover-enter' : 'lg-popover-exit'} absolute bottom-full left-0 mb-2 w-60 rounded-xl p-1.5 z-40 space-y-0.5 text-xs`}
          >
            <button
              type="button"
              onClick={() => {
                setPlusMenuOpen(false)
                if (!activeWs?.rootPath && recentFolderWorkspaces.length === 0) {
                  void bindFolderToActiveSession()
                } else {
                  setWorkspacePopoverOpen(true)
                }
              }}
              className="ea-focus lg-interactive w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 cursor-pointer hover:bg-zinc-100"
              style={{ color: 'var(--lg-text-primary)' }}
            >
              <span className="flex items-center gap-2 min-w-0">
                <FolderSimple
                  size={14}
                  weight={activeWs?.rootPath ? 'fill' : 'regular'}
                  style={{ color: activeWs?.rootPath ? 'var(--lg-blue)' : 'var(--lg-text-secondary)' }}
                  aria-hidden="true"
                />
                <span className="truncate">
                  {activeWs?.rootPath ? `工作区 · ${activeWs.name}` : '绑定本地文件夹'}
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPlusMenuOpen(false)
                void handleToggleAt()
              }}
              className="ea-focus lg-interactive w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 cursor-pointer hover:bg-zinc-100"
              style={{ color: 'var(--lg-text-primary)' }}
            >
              <span className="flex items-center gap-2">
                <At size={14} style={{ color: 'var(--lg-text-secondary)' }} aria-hidden="true" />
                <span>引用本地文件</span>
              </span>
              <span className="ea-mono text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
                @
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPlusMenuOpen(false)
                handleToggleSlash()
              }}
              className="ea-focus lg-interactive w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 cursor-pointer hover:bg-zinc-100"
              style={{ color: 'var(--lg-text-primary)' }}
            >
              <span className="flex items-center gap-2">
                <Sparkle size={14} style={{ color: 'var(--lg-text-secondary)' }} aria-hidden="true" />
                <span>调用技能</span>
              </span>
              <span className="ea-mono text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
                /
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPlusMenuOpen(false)
                fileInputRef.current?.click()
              }}
              className="ea-focus lg-interactive w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 cursor-pointer hover:bg-zinc-100"
              style={{ color: 'var(--lg-text-primary)' }}
            >
              <span className="flex items-center gap-2">
                <ImageIcon size={14} style={{ color: 'var(--lg-text-secondary)' }} aria-hidden="true" />
                <span>添加图片</span>
              </span>
            </button>

            <div
              className="mt-1 pt-1.5 px-2.5 pb-1 border-t flex items-center justify-between text-[11px]"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-muted)' }}
            >
              <span className="flex items-center gap-1.5">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ background: isAcp ? 'var(--lg-blue)' : '#111111' }}
                />
                <span>{isCodexAcp ? 'Codex 引擎' : isAcp ? 'Google 引擎' : '自定义 API'}</span>
              </span>
              {isLocked && (
                <span className="inline-flex items-center gap-1">
                  <LockSimple size={10} aria-hidden="true" />
                  已锁定
                </span>
              )}
            </div>
          </div>
        )}

        {queuedSteer && (
          <div
            className="lg-capsule lg-chip-enter mb-2 px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2.5"
            style={{
              background: 'var(--lg-content-subtle)',
              borderColor: 'var(--lg-border-blue)'
            }}
          >
            <div className="min-w-0 flex-1 flex items-center gap-2">
              <span
                className="px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold shrink-0"
                style={{ background: 'var(--lg-blue-soft)', color: 'var(--lg-blue)' }}
              >
                排队待发
              </span>
              <span className="truncate" style={{ color: 'var(--lg-text-primary)' }}>
                {queuedSteer.text}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const pending = queuedSteer
                  setQueuedSteerByDraft((prev) => ({ ...prev, [draftId]: null }))
                  void abortActiveRun().then(() => {
                    setTimeout(() => {
                      void sendMessage(pending.text, {
                        files: pending.files,
                        images: pending.images,
                        skills: pending.skills
                      })
                    }, 180)
                  })
                }}
                className="ea-focus h-6 px-2 rounded-md text-[11px] font-medium cursor-pointer"
                style={{ background: 'var(--lg-blue)', color: '#FFFFFF' }}
                title="中止当前执行并立刻发送此插话"
              >
                立即插队
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = queuedSteer
                  setQueuedSteerByDraft((prev) => ({ ...prev, [draftId]: null }))
                  updateDraft(draftId, (d) => ({
                    ...d,
                    text: d.text.trim() ? d.text : pending.text
                  }))
                }}
                className="ea-focus p-1 rounded hover:bg-black/5 cursor-pointer"
                style={{ color: 'var(--lg-text-muted)' }}
                title="撤回排队并放回输入框"
                aria-label="撤回排队"
              >
                <X size={12} />
              </button>
            </div>
          </div>
        )}

        {(compactNotice || toastNotice) && (
          <div
            className="lg-capsule lg-toast-enter mb-2 px-3 py-1.5 rounded-lg text-xs flex items-center justify-between"
            style={{ color: 'var(--lg-blue)' }}
          >
            <span className="font-medium">{toastNotice ?? compactNotice}</span>
          </div>
        )}

        {/* Calm Monochrome Composer Box */}
        <div
          data-enhancing={enhancingPrompt ? 'true' : undefined}
          className="lg-capsule lg-composer-box rounded-2xl p-3 space-y-2.5"
        >
          {(attachedSkillIds.length > 0 || attachedFiles.length > 0 || attachedImages.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {attachedSkillIds.map((skillId) => {
                const sk = skills.find((s) => s.id === skillId)
                return (
                  <span
                    key={skillId}
                    className="lg-chip-enter inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-medium"
                    style={{
                      background: '#111111',
                      borderColor: '#111111',
                      color: '#FFFFFF'
                    }}
                  >
                    <Sparkle size={11} aria-hidden="true" />
                    <span>/{sk?.name ?? skillId}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachedSkillIds((prev) => prev.filter((x) => x !== skillId))
                      }
                      aria-label={`移除技能 ${sk?.name ?? skillId}`}
                      className="cursor-pointer hover:opacity-75"
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </span>
                )
              })}
              {attachedFiles.map((f) => (
                <span
                  key={f}
                  className="lg-chip-enter inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs"
                  style={{
                    background: 'var(--lg-blue-soft)',
                    borderColor: 'var(--lg-border-blue)',
                    color: 'var(--lg-blue)'
                  }}
                >
                  @{f}
                  <button
                    type="button"
                    onClick={() => setAttachedFiles((prev) => prev.filter((x) => x !== f))}
                    aria-label={`移除 ${f}`}
                    className="cursor-pointer hover:opacity-75"
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </span>
              ))}
              {attachedImages.map((img, i) => (
                <span
                  key={`${img.name ?? 'img'}_${i}`}
                  className="lg-chip-enter inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs"
                  style={{
                    background: 'var(--lg-content-subtle)',
                    borderColor: 'var(--lg-border-hairline)',
                    color: 'var(--lg-text-secondary)'
                  }}
                >
                  {img.name || `图片 ${i + 1}`}
                  <button
                    type="button"
                    onClick={() => setAttachedImages((prev) => prev.filter((_, idx) => idx !== i))}
                    aria-label="移除图片"
                    className="cursor-pointer hover:opacity-75"
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            data-composer-input="true"
            rows={2}
            value={text}
            onChange={(e) => handleTextChange(e.target.value, e.target.selectionStart)}
            onPaste={(e) => void handlePaste(e)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return

              if (atPopoverOpen && atMatches.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setAtSelectedIdx((i) => (i + 1) % atMatches.length)
                  return
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setAtSelectedIdx((i) => (i - 1 + atMatches.length) % atMatches.length)
                  return
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault()
                  const chosen = atMatches[atSelectedIdx] ?? atMatches[0]
                  if (chosen) handlePickAtFile(chosen)
                  return
                }
              }

              if (slashPopoverOpen && combinedSlashEntries.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setSlashSelectedIdx((i) => (i + 1) % combinedSlashEntries.length)
                  return
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setSlashSelectedIdx(
                    (i) => (i - 1 + combinedSlashEntries.length) % combinedSlashEntries.length
                  )
                  return
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault()
                  const chosen = combinedSlashEntries[slashSelectedIdx] ?? combinedSlashEntries[0]
                  if (chosen) {
                    if (chosen.kind === 'acp') handlePickCommand(chosen.cmd)
                    else handlePickSlashSkill(chosen.id)
                  }
                  return
                }
              }

              if (e.key === 'Tab' && e.shiftKey) {
                e.preventDefault()
                void cyclePermissionMode().then(() => {
                  const nextMode = useAppStore.getState().activeSession?.permissionMode
                  const label =
                    nextMode === 'auto' ? '自动执行' : nextMode === 'ask' ? '每次确认' : '操作前询问'
                  showToast(`已切换权限模式：${label} (Shift+Tab)`, 1600)
                })
                return
              }

              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (slashPopoverOpen && text.trim() === '/') return
                void handleSend()
              }
            }}
            placeholder={isBusy ? '执行中可继续输入，按 Enter 排队插话…' : '输入消息…（Shift+Tab 切换执行/确认模式）'}
            aria-label="消息内容"
            className="w-full bg-transparent resize-none text-sm focus:outline-none leading-relaxed px-0.5 ea-no-scrollbar overflow-y-auto"
            style={{ color: 'var(--lg-text-primary)', minHeight: '48px', maxHeight: '260px' }}
          />

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              void (async () => {
                for (const f of files) {
                  const block = await readFileAsImageBlock(f)
                  setAttachedImages((prev) => [...prev, block])
                }
              })()
              e.target.value = ''
            }}
          />

          {standaloneDraft && (standaloneDraft.remainingText || attachedFiles.length > 0 ||
            attachedImages.length > 0 || attachedSkillIds.length > 0) && (
            <p className="text-xs" style={{ color: 'var(--lg-text-secondary)' }}>
              一次发送 {standaloneDraft.command}、正文与附件；指令成功后自动继续。
            </p>
          )}
          <div className="composer-toolbar">
            <div className="composer-additions">
            <button
              type="button"
              onClick={() => {
                const next = !plusMenuOpen
                closeAllPopovers()
                setPlusMenuOpen(next)
              }}
              className="ea-focus lg-interactive w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-zinc-100 shrink-0"
              style={{
                background: plusMenuOpen ? 'var(--lg-content-subtle)' : 'transparent',
                color: plusMenuOpen ? '#111111' : 'var(--lg-text-secondary)'
              }}
              aria-label="添加文件、技能或设置工作区"
              title="工作区、引用文件、调用技能、图片与角色"
            >
              <Plus size={15} weight="bold" aria-hidden="true" />
            </button>
            <button type="button" onClick={handleToggleSlash} aria-expanded={slashPopoverOpen}
              aria-label="指令与技能" className="ea-focus composer-slash cursor-pointer">
              <span aria-hidden="true">/</span><span>指令</span>
            </button>
            {isAcp && <button type="button" className="surface-text" disabled={isBusy || compacting}
              title="一次提交 /plan 与当前正文、附件和已选技能"
              onClick={() => {
                if (sessionCommands.length && !sessionCommands.some(c => c.name.toLowerCase() === 'plan')) {
                  showToast('当前引擎未提供 /plan，请在指令菜单查看可用操作'); return
                }
                const submitted = getDraft(draftId)
                const submittedUndo = enhanceUndoByDraft[draftId] ?? []
                clearSubmittedDraft(draftId, submitted)
                resetEnhanceUndo(draftId)
                void sendMessage(text.trim(), { files: attachedFiles, images: attachedImages, skills: attachedSkillIds }, '/plan').then((accepted) => {
                  if (!accepted) {
                    updateDraft(draftId, (cur) => (cur.text ? cur : submitted))
                    if (submittedUndo.length > 0) {
                      setEnhanceUndoByDraft((prev) => ({ ...prev, [draftId]: submittedUndo }))
                    }
                  }
                })
              }}>规划</button>}
            </div>

            <div className="composer-options">
              {/* Compact Permission Pill */}
              <button
                type="button"
                onClick={() => void cyclePermissionMode()}
                className="ea-focus lg-interactive h-7 px-2 rounded-full border flex items-center gap-1.5 text-xs cursor-pointer hover:bg-zinc-50 shrink-0 whitespace-nowrap"
                style={{
                  borderColor: 'var(--lg-border-hairline)',
                  color: 'var(--lg-text-secondary)'
                }}
                title={`执行方式：${permLabel}（点击切换）`}
              >
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: permDotColor }} />
                <span>{permShortLabel}</span>
                <CaretDown size={10} style={{ color: 'var(--lg-text-muted)' }} aria-hidden="true" />
              </button>

              {/* Mini Circular SVG Context Gauge */}
              {showContextGauge && (
                <button
                  type="button"
                  disabled={compacting}
                  onClick={() => {
                    setCompacting(true)
                    void compactContext().finally(() => setCompacting(false))
                  }}
                  className="ea-focus lg-interactive h-7 px-2 rounded-lg flex items-center gap-1.5 text-xs cursor-pointer hover:bg-zinc-100 disabled:opacity-40 shrink-0 whitespace-nowrap"
                  style={{ color: 'var(--lg-text-muted)' }}
                  title={`上下文占用约 ${contextPercent}% · 点击精简历史上下文`}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="-rotate-90 shrink-0">
                    <circle
                      cx="8"
                      cy="8"
                      r="6"
                      fill="none"
                      stroke="#E4E4E7"
                      strokeWidth="2"
                    />
                    <circle
                      cx="8"
                      cy="8"
                      r="6"
                      fill="none"
                      stroke={contextPercent >= 80 ? 'var(--lg-danger)' : 'var(--lg-blue)'}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeDasharray={`${(Math.min(100, contextPercent) / 100) * 37.7} 37.7`}
                    />
                  </svg>
                  <span className="ea-tabular text-[11px]">
                    {compacting ? '精简中' : `${contextPercent}%`}
                  </span>
                </button>
              )}

              {/* Borderless Model Picker */}
              <button
                type="button"
                onClick={() => {
                  const next = !modelPopoverOpen
                  closeAllPopovers()
                  setModelPopoverOpen(next)
                }}
                className="ea-focus lg-interactive h-7 px-2 rounded-lg flex items-center gap-1 text-xs font-medium cursor-pointer hover:bg-zinc-100 min-w-0 max-w-[148px] @[640px]:max-w-[180px]"
                style={{ color: 'var(--lg-text-primary)' }}
                title="切换当前对话模型"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ background: isAcp ? 'var(--lg-blue)' : '#111111' }}
                />
                <span className="truncate min-w-0">{modelLabel}</span>
                <CaretDown
                  size={10}
                  className={`shrink-0 transition-transform duration-150 ${modelPopoverOpen ? 'rotate-180' : ''}`}
                  style={{ color: 'var(--lg-text-muted)' }}
                  aria-hidden="true"
                />
              </button>

              {/* Borderless Thinking Picker — Shown ONLY When Supported */}
              {thinkingAvailable && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !thinkingPopoverOpen
                    closeAllPopovers()
                    setThinkingPopoverOpen(next)
                  }}
                  className="ea-focus lg-interactive h-7 px-2 rounded-lg flex items-center gap-1 text-xs cursor-pointer hover:bg-zinc-100 shrink-0 whitespace-nowrap"
                  style={{ color: 'var(--lg-text-secondary)' }}
                  title="调节模型思考深度"
                >
                  <span>{friendlyThinkingLabel(activeSession?.thinkingLevel)}</span>
                  <CaretDown size={10} style={{ color: 'var(--lg-text-muted)' }} aria-hidden="true" />
                </button>
              )}

              {/* Action Duo: Undo Enhance, Streaming Enhance / Cancel */}
              <div className="flex items-center gap-1 shrink-0">
                {canUndoEnhance && (
                  <button
                    type="button"
                    onClick={handleUndoEnhance}
                    className="ea-focus lg-interactive lg-chip-enter h-7 px-2 rounded-lg flex items-center gap-1 text-[11px] font-medium cursor-pointer border"
                    style={{
                      background: 'var(--lg-content-subtle)',
                      borderColor: 'var(--lg-border-hairline)',
                      color: 'var(--lg-text-secondary)'
                    }}
                    title="撤回上一次提示词优化，恢复原文本"
                  >
                    <ArrowUUpLeft size={12} aria-hidden="true" />
                    <span>撤回优化</span>
                  </button>
                )}

                {enhancingPrompt ? (
                  <button
                    type="button"
                    onClick={handleCancelEnhance}
                    className="ea-focus lg-interactive lg-chip-enter h-7 px-2 rounded-lg flex items-center gap-1 text-[11px] font-medium cursor-pointer border"
                    style={{
                      background: 'var(--lg-blue-soft)',
                      borderColor: 'var(--lg-border-blue)',
                      color: 'var(--lg-blue)'
                    }}
                    title="点击取消流式优化并还原原文"
                  >
                    <Stop size={11} weight="fill" aria-hidden="true" />
                    <span>取消优化</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleEnhancePrompt()}
                    className="ea-focus lg-interactive w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer hover:bg-black/5 disabled:opacity-35"
                    style={{
                      color: text.trim()
                        ? 'var(--lg-text-primary)'
                        : 'var(--lg-text-muted)'
                    }}
                    aria-label="润色提示词"
                    title={
                      text.trim()
                        ? '流式润色并结构化当前提示词（支持撤回）'
                        : '输入想法后点击即可流式润色提示词'
                    }
                  >
                    <MagicWand size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            <div className="composer-submit">
            {isBusy ? (
              <button
                type="button"
                onClick={() => void abortActiveRun()}
                className="ea-focus lg-interactive w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                style={{ background: 'var(--lg-danger)', color: '#FFFFFF' }}
                aria-label="停止回复"
                title="停止回复"
              >
                <Stop size={12} weight="fill" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!hasDraftContent || compacting}
                className="ea-focus lg-interactive w-8 h-8 rounded-full flex items-center justify-center cursor-pointer disabled:cursor-default"
                style={{
                  background: hasDraftContent ? 'var(--lg-blue)' : 'var(--lg-content-pill)',
                  color: hasDraftContent ? '#FFFFFF' : 'var(--lg-text-muted)'
                }}
                aria-label="发送消息"
                title="发送（Enter）"
              >
                <ArrowUp size={15} weight="bold" aria-hidden="true" />
              </button>
            )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
