import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { ScheduledTaskInput } from '../../../shared/types/schedule'
import type { IpcContext } from '../context'

export function registerSchedulesHandlers(context: Pick<IpcContext, 'store' | 'scheduleRunner'>): void {
  const { store, scheduleRunner } = context

  // Scheduled Tasks
  ipcMain.handle(IPC_CHANNELS.SCHEDULE_LIST, () => store.listScheduledTasks())
  ipcMain.handle(IPC_CHANNELS.SCHEDULE_SAVE, (_, input: ScheduledTaskInput) =>
    store.saveScheduledTask(input)
  )
  ipcMain.handle(IPC_CHANNELS.SCHEDULE_DELETE, (_, id: string) => store.deleteScheduledTask(id))
  ipcMain.handle(IPC_CHANNELS.SCHEDULE_RUN_NOW, (_, id: string) => scheduleRunner.runTaskNow(id))

}
