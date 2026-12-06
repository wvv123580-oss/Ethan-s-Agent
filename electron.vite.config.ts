import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const dominoShimPath = resolve('src/main/shims/domino.ts').replace(/\\/g, '/')

/**
 * Main and preload bundle all pure-JS runtime dependencies directly into `out/`
 * (only `electron` and Node.js built-ins remain external), so the packaged Windows
 * NSIS installer is 100% self-contained with zero node_modules / symlink issues.
 */
export default defineConfig({
  main: {
    plugins: [
      {
        name: 'shim-turndown-domino',
        transform(code, id) {
          if (id.includes('turndown') && code.includes('@mixmark-io/domino')) {
            return {
              code:
                `import __dominoShim from ${JSON.stringify(dominoShimPath)};\n` +
                code.replace(/require\(['"]@mixmark-io\/domino['"]\)/g, '__dominoShim'),
              map: null
            }
          }
          return null
        }
      }
    ],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    },
    build: {
      rollupOptions: {
        external: ['electron', 'node:sqlite', 'original-fs']
      }
    }
  },
  preload: {
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    },
    build: {
      rollupOptions: {
        external: ['electron']
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer'),
        '@shared': resolve('src/shared')
      }
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined
            if (id.includes('highlight.js') || id.includes('react-markdown') || id.includes('remark') || id.includes('micromark') || id.includes('mdast') || id.includes('hast') || id.includes('unified')) {
              return 'vendor-markdown'
            }
            if (id.includes('@phosphor-icons')) {
              return 'vendor-icons'
            }
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('zustand') || id.includes('i18next')) {
              return 'vendor-react'
            }
            return undefined
          }
        }
      }
    },
    plugins: [react(), tailwindcss()]
  }
})
