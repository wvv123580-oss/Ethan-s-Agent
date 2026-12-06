import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { IpcContext } from '../context'

export function registerExecutionHandlers(context: Pick<IpcContext, 'snapshotManager' | 'commandRunner'>): void {
  const { snapshotManager, commandRunner } = context

  // Snapshots
  ipcMain.handle(IPC_CHANNELS.SNAPSHOT_UNDO_FILE, (_, snapshotId: string) => {
    return snapshotManager.undoSnapshot(snapshotId)
  })
  ipcMain.handle(IPC_CHANNELS.SNAPSHOT_UNDO_TURN, (_, sessionId: string, turnId: string) => {
    return snapshotManager.undoTurn(sessionId, turnId)
  })

  // Background Tasks
  ipcMain.handle(IPC_CHANNELS.TASK_LIST, () => commandRunner.listTasks())
  ipcMain.handle(IPC_CHANNELS.TASK_STOP, (_, taskId: string) => commandRunner.stopTask(taskId))

}
