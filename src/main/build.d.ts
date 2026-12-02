/** Set by electron.vite.config.ts: true only in a build made with `--mode qa`. */
declare const __COPILOT_QA__: boolean

/** Build stamp (`<sha> · DD.MM HH:mm`) injected at bundle time by electron.vite.config.ts. */
declare const __PRAGMA_BUILD__: string | undefined

/** pdfjs ships no types for it; I only hand it to pdfjs itself. */
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs'
