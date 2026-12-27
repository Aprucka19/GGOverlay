export interface Update {
  version: string
  mode: 'restart' | 'reinstall' | 'page'
  status: 'available' | 'downloading' | 'ready'
  error?: string
}

/** API provided by the Electron preload script; absent in a normal browser. */
export interface Desktop {
  platform: string
  setOverlay(visible: boolean): void
  overlayVisible(): Promise<boolean>
  setInteractive(on: boolean): void
  quit(): void
  /** Unlock the overlay so its boxes can be dragged and resized. */
  arrangeOverlay(): void
  currentUpdate(): Promise<Update | null>
  applyUpdate(): void
  onUpdate(cb: (update: Update | null) => void): () => void
  onOverlayChange(cb: (visible: boolean) => void): () => void
  /** Where the overlay's boxes are, so wiggling over them can wake it. */
  setHitAreas(areas: { rects: { x: number; y: number; width: number; height: number }[]; wiggle: boolean; hold: boolean }): void
  /** The overlay window was hidden or shown again with the hotkey. */
  onOverlayShown(cb: (shown: boolean) => void): () => void
  /** The global "I have drunk it" hotkey. Only the main window gets it. */
  onDoneKey(cb: () => void): () => void
  onCommand(cb: (cmd: 'interactive' | 'passive' | 'palette' | 'hover') => void): () => void
}

export const desktop: Desktop | undefined = (globalThis as any).ggDesktop
