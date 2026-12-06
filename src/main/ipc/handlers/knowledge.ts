import fs from 'node:fs'
import path from 'node:path'
import { ipcMain, shell } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { MemoryInput, MemoryScope } from '../../../shared/types/memory'
import type { SkillInput } from '../../../shared/types/workspace'
import type { IpcContext } from '../context'

export function registerKnowledgeHandlers(context: Pick<IpcContext, 'store' | 'contextBuilder'>): void {
  const { store, contextBuilder } = context

  // Memory
  ipcMain.handle(IPC_CHANNELS.MEMORY_LIST, () => store.listMemories())
  ipcMain.handle(IPC_CHANNELS.MEMORY_SAVE, (_, input: MemoryInput) => store.saveMemory(input))
  ipcMain.handle(IPC_CHANNELS.MEMORY_DELETE, (_, id: string) => store.deleteMemory(id))
  ipcMain.handle(IPC_CHANNELS.MEMORY_CLEAR, (_, scope?: MemoryScope) => store.clearMemories(scope))

  // Global Skills Management
  ipcMain.handle(IPC_CHANNELS.SKILL_SAVE, (_, input: SkillInput) =>
    contextBuilder.saveGlobalSkill(input)
  )
  ipcMain.handle(IPC_CHANNELS.SKILL_DELETE, (_, skillId: string) =>
    contextBuilder.deleteGlobalSkill(skillId)
  )
  ipcMain.handle(IPC_CHANNELS.SKILL_OPEN_DIR, async (_, workspaceId?: string) => {
    const ws = workspaceId ? store.getWorkspace(workspaceId) : undefined
    const targetDir = ws?.rootPath
      ? path.join(ws.rootPath, '.agents', 'skills')
      : contextBuilder.getGlobalSkillsDir()
    fs.mkdirSync(targetDir, { recursive: true })
    const errMsg = await shell.openPath(targetDir)
    return { ok: !errMsg, path: targetDir }
  })

}
