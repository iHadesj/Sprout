/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** Document Picture-in-Picture (Chrome e Edge 116+): uma janelinha que fica por cima de tudo. */
interface DocumentPictureInPicture extends EventTarget {
  requestWindow(options?: { width?: number; height?: number; disallowReturnToOpener?: boolean }): Promise<Window>
  readonly window: Window | null
}

interface Window {
  /** Só existe nos navegadores que têm a janelinha flutuante (Chrome e Edge no computador). */
  documentPictureInPicture?: DocumentPictureInPicture
  /** Só em desenvolvimento: a cena 3D aberta, pra inspecionar no console e nos testes E2E. */
  __sprout3d?: { scene: import('three').Scene; gl: import('three').WebGLRenderer; camera: import('three').Camera }
  /** Só em desenvolvimento: o relógio do cervinho da surpresa, pros testes E2E pararem num momento. */
  __sproutFawn?: { t: number; hold: boolean; hops: number; act: string; done: boolean }
  /** dev: a mão passando pela ilha (useHandTouch), pra conferir nos testes E2E */
  __sproutTouch?: { touch: number; stir: number; over: Set<string> }
  /** Só em desenvolvimento: o store do foco, pros testes E2E envelhecerem a sessão. */
  __sproutFocus?: typeof import('./stores/focusStore').useFocusStore
}
