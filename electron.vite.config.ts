import { execSync } from 'node:child_process'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const alias = { '@shared': resolve(__dirname, 'src/shared') }

function buildTag(): string {
  let sha = 'dev'
  try {
    sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev'
  } catch {
    /* non-git archive */
  }
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${sha} · ${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`
}

// Acceptance tests drive a packaged app through the debugging port, so `--mode qa` builds one that still has it. It is
// decided here and not when the app starts; scripts/before-pack.cjs finds the banner and keeps such a build out of release/.
export default defineConfig(({ mode }) => {
  const qa = mode === 'qa'
  return {
    main: {
      resolve: { alias },
      define: {
        __COPILOT_QA__: JSON.stringify(qa),
        __PRAGMA_BUILD__: JSON.stringify(buildTag())
      },
      build: {
        externalizeDeps: true,
        rollupOptions: {
          external: ['node:sqlite'],
          input: { index: resolve(__dirname, 'src/main/index.ts'), 'import-process': resolve(__dirname, 'src/main/context/import-process.ts') },
          output: qa ? { banner: '/* copilot-qa-build */' } : {}
        }
      }
    },
    preload: {
      resolve: { alias },
      build: { externalizeDeps: true }
    },
    renderer: {
      root: 'src/renderer',
      resolve: { alias },
      plugins: [react()],
      build: {
        rollupOptions: {
          input: {
            index: resolve(__dirname, 'src/renderer/index.html'),
            overlay: resolve(__dirname, 'src/renderer/overlay.html'),
            picker: resolve(__dirname, 'src/renderer/picker.html')
          }
        }
      }
    }
  }
})
