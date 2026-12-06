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

export const useDrafts = create<{ drafts: Record<string, ComposerDraft> }>(() => ({ drafts: {} }))

export function getDraft(id: string): ComposerDraft {
  return useDrafts.getState().drafts[id] ?? readDraft(id)
}

export function loadDraft(id: string): void {
  if (!(id in useDrafts.getState().drafts)) {
    useDrafts.setState(({ drafts }) => ({ drafts: { ...drafts, [id]: readDraft(id) } }))
  }
}

export function updateDraft(id: string, update: (draft: ComposerDraft) => ComposerDraft): void {
  const previous = getDraft(id)
  const draft = update(previous)
  useDrafts.setState(({ drafts }) => ({ drafts: { ...drafts, [id]: draft } }))
  try {
    if (!draft.text && !draft.files.length && !draft.images.length && !draft.skills.length) {
      localStorage.removeItem(keyFor(id))
    } else {
      const { images: _, ...lightweight } = draft
      localStorage.setItem(keyFor(id), JSON.stringify(lightweight))
    }
  } catch {}
  if (previous.images === draft.images) return
  try {
    // Clear the old snapshot first, so exceeding quota cannot restore a stale image set.
    localStorage.removeItem(imagesKeyFor(id))
    if (draft.images.length) localStorage.setItem(imagesKeyFor(id), JSON.stringify(draft.images))
  } catch {}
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
