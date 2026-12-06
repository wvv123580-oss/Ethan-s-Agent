import { parseHTML } from 'linkedom'

/**
 * Pure-JS shim for `@mixmark-io/domino` used by `turndown` in Node/Electron main process.
 * Delegates directly to `linkedom`, which is already bundled inline into `out/main/index.js`.
 */
export function createDocument(html = ''): Document {
  return parseHTML(html).document as unknown as Document
}

export default {
  createDocument
}
