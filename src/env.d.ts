/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly APP_VERSION: string
  readonly APP_BUILD: string
  readonly APP_BUILT: string
  /** The body tracker's two files (vite-body-tracker.ts); not there in the unit checks. */
  readonly BODY_FILES?: Record<'model' | 'wasm', { file: string; size: number }>
}
