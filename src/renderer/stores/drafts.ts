import { create } from 'zustand'
import type { ImageContentBlock } from '../../shared/types/provider'

export interface ComposerDraft {
  text: string
  files: string[]
  images: ImageContentBlock[]
  skills: string[]
  workspaceId: string
}

const emptyDraft: ComposerDraft = { text: '', files: [], images: [], skills: [], workspaceId: '' }
const keyFor = (id: string) => `ethans-agent:draft:${id}`
const imagesKeyFor = (id: string) => `${keyFor(id)}:images`

function readDraft(id: string): ComposerDraft {
  try {
    return {
      ...emptyDraft,
      ...JSON.parse(localStorage.getItem(keyFor(id)) ?? '{}'),
      images: JSON.parse(localStorage.getItem(imagesKeyFor(id)) ?? '[]')
    }
  } catch {
    return emptyDraft
  }
}

export const useDrafts = create<{
  drafts: Record<string, ComposerDraft>
  lastStorageWarning: string | null
}>(() => ({ drafts: {}, lastStorageWarning: null }))

export function clearDraftStorageWarning(): void {
  useDrafts.setState({ lastStorageWarning: null })
}

export function getDraft(id: string): ComposerDraft {
  return useDrafts.getState().drafts[id] ?? readDraft(id)
}

export function loadDraft(id: string): void {
  if (!(id in useDrafts.getState().drafts)) {
    useDrafts.setState(({ drafts }) => ({ drafts: { ...drafts, [id]: readDraft(id) } }))
  }
}

const pendingTextWrites = new Map<string, ReturnType<typeof setTimeout>>()
const lastPersistAt = new Map<string, number>()
const TEXT_PERSIST_THROTTLE_MS = 260

function flushLightweightDraft(id: string): void {
  const timer = pendingTextWrites.get(id)
  if (timer) {
    clearTimeout(timer)
    pendingTextWrites.delete(id)
  }
  const draft = useDrafts.getState().drafts[id]
  if (!draft) return
  lastPersistAt.set(id, Date.now())
  try {
    if (!draft.text && !draft.files.length && !draft.images.length && !draft.skills.length) {
      localStorage.removeItem(keyFor(id))
    } else {
      const { images: _, ...lightweight } = draft
      localStorage.setItem(keyFor(id), JSON.stringify(lightweight))
    }
  } catch {}
}

function flushAllPendingDrafts(): void {
  for (const id of Array.from(pendingTextWrites.keys())) {
    flushLightweightDraft(id)
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushAllPendingDrafts)
  window.addEventListener('pagehide', flushAllPendingDrafts)
}

export function updateDraft(id: string, update: (draft: ComposerDraft) => ComposerDraft): void {
  const previous = getDraft(id)
  const draft = update(previous)
  useDrafts.setState(({ drafts }) => ({ drafts: { ...drafts, [id]: draft } }))

  const isCleared = !draft.text && !draft.files.length && !draft.images.length && !draft.skills.length
  const isTextOnlyEdit =
    !isCleared &&
    previous.files === draft.files &&
    previous.images === draft.images &&
    previous.skills === draft.skills &&
    previous.workspaceId === draft.workspaceId

  const sinceLast = Date.now() - (lastPersistAt.get(id) ?? 0)
  if (isTextOnlyEdit && sinceLast < TEXT_PERSIST_THROTTLE_MS) {
    const existing = pendingTextWrites.get(id)
    if (existing) clearTimeout(existing)
    pendingTextWrites.set(
      id,
      setTimeout(() => {
        pendingTextWrites.delete(id)
        flushLightweightDraft(id)
      }, TEXT_PERSIST_THROTTLE_MS - sinceLast)
    )
  } else {
    flushLightweightDraft(id)
  }

  if (previous.images === draft.images) return
  try {
    // Clear the old snapshot first, so exceeding quota cannot restore a stale image set.
    localStorage.removeItem(imagesKeyFor(id))
    if (draft.images.length) localStorage.setItem(imagesKeyFor(id), JSON.stringify(draft.images))
    if (useDrafts.getState().lastStorageWarning) {
      useDrafts.setState({ lastStorageWarning: null })
    }
  } catch {
    useDrafts.setState({
      lastStorageWarning: '图片草稿体积超出本地缓存上限，当前发送不受影响，但重启后图片草稿可能无法保留。'
    })
  }
}

export function clearSubmittedDraft(id: string, submitted: ComposerDraft): void {
  if (getDraft(id) === submitted) updateDraft(id, () => emptyDraft)
}

export function forgetDraft(id: string): void {
  updateDraft(id, () => emptyDraft)
  useDrafts.setState(({ drafts }) => {
    const next = { ...drafts }
    delete next[id]
    return { drafts: next }
  })
}
