import fs from 'node:fs'
import path from 'node:path'

interface StoredSecret {
  encrypted: boolean
  value: string // base64 when encrypted via safeStorage, utf8 in fallback
}

type ElectronSafeStorage = {
  isEncryptionAvailable: () => boolean
  encryptString: (plainText: string) => Buffer
  decryptString: (encrypted: Buffer) => string
}

/**
 * SecretVault encrypts API keys using Electron safeStorage (Windows DPAPI)
 * when available, with an atomic file store and safe fallback for Node test runs.
 */
export class SecretVault {
  private filePath: string
  private cache: Record<string, StoredSecret> = {}
  private safeStorage: ElectronSafeStorage | null = null

  constructor(dataDir: string, safeStorageImpl?: ElectronSafeStorage | null) {
    this.filePath = path.join(dataDir, 'secrets.json')
    this.safeStorage = safeStorageImpl ?? null
    this.load()
  }

  private getSafeStorage(): ElectronSafeStorage | null {
    if (this.safeStorage !== null) return this.safeStorage
    try {
      // Dynamic require so pure Node / Vitest can import this file without Electron
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require('electron') as { safeStorage?: ElectronSafeStorage }
      if (electron?.safeStorage) {
        this.safeStorage = electron.safeStorage
        return this.safeStorage
      }
    } catch {
      // Not running inside Electron
    }
    return null
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8')
        this.cache = JSON.parse(raw) as Record<string, StoredSecret>
      }
    } catch {
      this.cache = {}
    }
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    const tmp = `${this.filePath}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.cache, null, 2), 'utf8')
    fs.renameSync(tmp, this.filePath)
  }

  setSecret(key: string, plaintext: string): void {
    if (!plaintext) {
      this.deleteSecret(key)
      return
    }
    const storage = this.getSafeStorage()
    if (storage && storage.isEncryptionAvailable()) {
      const cipher = storage.encryptString(plaintext)
      this.cache[key] = { encrypted: true, value: cipher.toString('base64') }
    } else {
      this.cache[key] = { encrypted: false, value: plaintext }
    }
    this.persist()
  }

  getSecret(key: string): string | null {
    const entry = this.cache[key]
    if (!entry) return null
    if (!entry.encrypted) return entry.value
    const storage = this.getSafeStorage()
    if (!storage || !storage.isEncryptionAvailable()) return null
    try {
      return storage.decryptString(Buffer.from(entry.value, 'base64'))
    } catch {
      return null
    }
  }

  hasSecret(key: string): boolean {
    return Boolean(this.cache[key]?.value)
  }

  isEncryptionAvailable(): boolean {
    try {
      const storage = this.getSafeStorage()
      return Boolean(storage?.isEncryptionAvailable())
    } catch {
      return false
    }
  }

  deleteSecret(key: string): void {
    if (key in this.cache) {
      delete this.cache[key]
      this.persist()
    }
  }
}
