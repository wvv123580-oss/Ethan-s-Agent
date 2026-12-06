import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

/**
 * Atomic file write with Windows EPERM/EBUSY rename fallback.
 */
export function atomicWriteFileSync(targetPath: string, data: string): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true })
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmpPath, data, 'utf8')
  try {
    fs.renameSync(tmpPath, targetPath)
  } catch {
    fs.copyFileSync(tmpPath, targetPath)
    try {
      fs.unlinkSync(tmpPath)
    } catch {
      // Ignore temp cleanup failure
    }
  }
}

/**
 * Async atomic file write with Windows EPERM/EBUSY rename fallback.
 */
export async function atomicWriteFile(targetPath: string, data: string): Promise<void> {
  await fsp.mkdir(path.dirname(targetPath), { recursive: true })
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
  await fsp.writeFile(tmpPath, data, 'utf8')
  try {
    await fsp.rename(tmpPath, targetPath)
  } catch {
    await fsp.copyFile(tmpPath, targetPath)
    await fsp.unlink(tmpPath).catch(() => {})
  }
}
