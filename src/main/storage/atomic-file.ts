import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])

function isRetryableRenameError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code
  return typeof code === 'string' && RETRYABLE_RENAME_CODES.has(code)
}

function sleepSync(ms: number): void {
  const sab = new SharedArrayBuffer(4)
  Atomics.wait(new Int32Array(sab), 0, 0, ms)
}

/**
 * Truly atomic file write: writes & fsyncs a sibling temp file, then atomically renames.
 * On Windows transient EPERM/EBUSY/EACCES locks (AV/indexer), retries rename with bounded backoff.
 * Never falls back to non-atomic copyFile truncation over the live target file.
 */
export function atomicWriteFileSync(targetPath: string, data: string): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true })
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
  const fd = fs.openSync(tmpPath, 'w')
  try {
    fs.writeFileSync(fd, data, 'utf8')
    try {
      fs.fsyncSync(fd)
    } catch {
      // Some virtual filesystems do not support fsync
    }
  } catch (err) {
    try {
      fs.closeSync(fd)
    } catch {
      // ignore
    }
    try {
      fs.unlinkSync(tmpPath)
    } catch {
      // ignore
    }
    throw err
  }
  fs.closeSync(fd)

  const maxAttempts = 6
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      fs.renameSync(tmpPath, targetPath)
      return
    } catch (err) {
      if (isRetryableRenameError(err) && attempt < maxAttempts) {
        sleepSync(15 * attempt)
        continue
      }
      try {
        fs.unlinkSync(tmpPath)
      } catch {
        // ignore temp cleanup failure
      }
      throw err
    }
  }
}

/**
 * Async truly atomic file write with bounded Windows EPERM/EBUSY/EACCES rename retries.
 * Never falls back to non-atomic copyFile over the live target file.
 */
export async function atomicWriteFile(targetPath: string, data: string): Promise<void> {
  await fsp.mkdir(path.dirname(targetPath), { recursive: true })
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
  const handle = await fsp.open(tmpPath, 'w')
  try {
    await handle.writeFile(data, 'utf8')
    await handle.sync().catch(() => {})
  } catch (err) {
    await handle.close().catch(() => {})
    await fsp.unlink(tmpPath).catch(() => {})
    throw err
  }
  await handle.close()

  const maxAttempts = 6
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await fsp.rename(tmpPath, targetPath)
      return
    } catch (err) {
      if (isRetryableRenameError(err) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 15 * attempt))
        continue
      }
      await fsp.unlink(tmpPath).catch(() => {})
      throw err
    }
  }
}
