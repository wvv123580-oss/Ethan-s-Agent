import type { ElectronAPI } from '../shared/ipc-channels'

declare global {
  interface Window {
    api: ElectronAPI
  }
}
export {}
