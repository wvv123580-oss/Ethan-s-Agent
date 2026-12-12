import { create } from 'zustand'

export type DrawerTabKind = 'newtab' | 'files' | 'terminal' | 'diff' | 'file-preview' | 'web-preview'

export interface WorkspaceDrawerTab {
  id: string
  kind: DrawerTabKind
  title: string
  filePath?: string
  url?: string
  createdAt: number
}

export interface OpenDrawerTabSpec {
  kind: DrawerTabKind
  title?: string
  filePath?: string
  url?: string
}

const MAX_DRAWER_TABS = 12

let tabSeq = 1
function nextTabId(kind: DrawerTabKind): string {
  tabSeq += 1
  return `dtab-${kind}-${tabSeq}`
}

function defaultTitleFor(spec: OpenDrawerTabSpec): string {
  if (spec.title?.trim()) return spec.title.trim()
  if (spec.kind === 'newtab') return '新建标签页'
  if (spec.kind === 'files') return '文件树'
  if (spec.kind === 'terminal') return '命令终端'
  if (spec.kind === 'diff') return '改动审阅'
  if (spec.kind === 'file-preview' && spec.filePath) {
    return spec.filePath.split(/[\\/]/).pop() || spec.filePath
  }
  if (spec.kind === 'web-preview' && spec.url) {
    return spec.url.replace(/^https?:\/\//i, '').slice(0, 36) || '网页预览'
  }
  return '预览'
}

function isSameTabTarget(tab: WorkspaceDrawerTab, spec: OpenDrawerTabSpec): boolean {
  if (tab.kind !== spec.kind) return false
  if (spec.kind === 'files' || spec.kind === 'terminal' || spec.kind === 'diff') return true
  if (spec.kind === 'file-preview') return tab.filePath === spec.filePath
  if (spec.kind === 'web-preview') return tab.url === spec.url
  return false
}

function createInitialTab(): WorkspaceDrawerTab {
  return {
    id: 'dtab-newtab-1',
    kind: 'newtab',
    title: '新建标签页',
    createdAt: Date.now()
  }
}

export interface DrawerTabsStore {
  tabs: WorkspaceDrawerTab[]
  activeTabId: string
  setActiveTab: (tabId: string) => void
  openNewTab: () => string
  openOrActivateTab: (spec: OpenDrawerTabSpec) => string
  replaceTab: (tabId: string, spec: OpenDrawerTabSpec) => void
  closeTab: (tabId: string) => void
  resetTabs: () => void
}

const initialTab = createInitialTab()

export const useDrawerTabs = create<DrawerTabsStore>((set, get) => ({
  tabs: [initialTab],
  activeTabId: initialTab.id,

  setActiveTab: (tabId) => {
    if (get().tabs.some((t) => t.id === tabId)) {
      set({ activeTabId: tabId })
    }
  },

  openNewTab: () => {
    const state = get()
    const current = state.tabs.find((t) => t.id === state.activeTabId)
    if (current?.kind === 'newtab') {
      return current.id
    }
    const created: WorkspaceDrawerTab = {
      id: nextTabId('newtab'),
      kind: 'newtab',
      title: '新建标签页',
      createdAt: Date.now()
    }
    let nextTabs = [...state.tabs, created]
    if (nextTabs.length > MAX_DRAWER_TABS) {
      const evictIdx = nextTabs.findIndex((t) => t.id !== created.id && t.id !== state.activeTabId)
      if (evictIdx >= 0) nextTabs.splice(evictIdx, 1)
    }
    set({ tabs: nextTabs, activeTabId: created.id })
    return created.id
  },

  openOrActivateTab: (spec) => {
    const state = get()
    if (spec.kind === 'newtab') {
      return state.openNewTab()
    }
    const existing = state.tabs.find((t) => isSameTabTarget(t, spec))
    if (existing) {
      set({ activeTabId: existing.id })
      return existing.id
    }

    const active = state.tabs.find((t) => t.id === state.activeTabId)
    if (active?.kind === 'newtab') {
      const updated: WorkspaceDrawerTab = {
        ...active,
        kind: spec.kind,
        title: defaultTitleFor(spec),
        filePath: spec.filePath,
        url: spec.url
      }
      set({
        tabs: state.tabs.map((t) => (t.id === active.id ? updated : t)),
        activeTabId: updated.id
      })
      return updated.id
    }

    const created: WorkspaceDrawerTab = {
      id: nextTabId(spec.kind),
      kind: spec.kind,
      title: defaultTitleFor(spec),
      filePath: spec.filePath,
      url: spec.url,
      createdAt: Date.now()
    }
    const nextTabs = [...state.tabs, created]
    if (nextTabs.length > MAX_DRAWER_TABS) {
      const evictIdx = nextTabs.findIndex((t) => t.id !== created.id && t.id !== state.activeTabId)
      if (evictIdx >= 0) nextTabs.splice(evictIdx, 1)
    }
    set({ tabs: nextTabs, activeTabId: created.id })
    return created.id
  },

  replaceTab: (tabId, spec) => {
    const state = get()
    const duplicate = spec.kind !== 'newtab'
      ? state.tabs.find((t) => t.id !== tabId && isSameTabTarget(t, spec))
      : undefined
    if (duplicate) {
      // Reuse existing duplicate and drop the placeholder tab
      const remaining = state.tabs.filter((t) => t.id !== tabId)
      set({ tabs: remaining, activeTabId: duplicate.id })
      return
    }
    set({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              kind: spec.kind,
              title: defaultTitleFor(spec),
              filePath: spec.filePath,
              url: spec.url
            }
          : t
      ),
      activeTabId: tabId
    })
  },

  closeTab: (tabId) => {
    const state = get()
    const idx = state.tabs.findIndex((t) => t.id === tabId)
    if (idx < 0) return
    const nextTabs = state.tabs.filter((t) => t.id !== tabId)
    if (nextTabs.length === 0) {
      const fresh: WorkspaceDrawerTab = {
        id: nextTabId('newtab'),
        kind: 'newtab',
        title: '新建标签页',
        createdAt: Date.now()
      }
      set({ tabs: [fresh], activeTabId: fresh.id })
      return
    }
    if (state.activeTabId === tabId) {
      const nextActive = nextTabs[Math.min(idx, nextTabs.length - 1)]
      set({ tabs: nextTabs, activeTabId: nextActive.id })
    } else {
      set({ tabs: nextTabs })
    }
  },

  resetTabs: () => {
    const fresh = createInitialTab()
    set({ tabs: [fresh], activeTabId: fresh.id })
  }
}))
