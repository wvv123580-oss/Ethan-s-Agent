export type MemoryCategory = 'preference' | 'fact' | 'workflow' | 'project'

export type MemoryScope = 'global' | 'workspace'

export type MemorySource = 'user' | 'agent'

export interface MemoryItem {
  id: string
  title: string
  content: string
  category: MemoryCategory
  scope: MemoryScope
  workspaceId?: string
  source: MemorySource
  enabled: boolean
  pinned: boolean
  createdAt: number
  updatedAt: number
}

export interface MemoryInput {
  id?: string
  title: string
  content: string
  category: MemoryCategory
  scope: MemoryScope
  workspaceId?: string
  source?: MemorySource
  enabled?: boolean
  pinned?: boolean
}
