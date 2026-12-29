export type SettingsPane = 'camera' | 'screen' | 'automation'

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
  openSettings(pane: SettingsPane): void
  cameraAccess(): Promise<boolean>
  overlayDisplay(): Promise<{ x: number; y: number; width: number; height: number } | null>
  setInteractive(on: boolean): void
  quit(): void
  /** Opens a shared Spotify Jam link; refuses anything else. */
  openJam(url: string): Promise<boolean>
  /** The Jam link on the clipboard, if that is what is there. */
  jamFromClipboard(): Promise<string | null>
  /** Unlock the overlay in arrange mode, with samples to drag and resize. */
  arrangeOverlay(): void
  currentUpdate(): Promise<Update | null>
  applyUpdate(): void
  /** What was open when an update restarted the app. Answers once, then null. */
  resuming(): Promise<{ room: boolean; overlay: boolean } | null>
  /** Whether there is a room to come back to after an update. */
  setInRoom(open: boolean): void
  onUpdate(cb: (update: Update | null) => void): () => void
  onOverlayChange(cb: (visible: boolean) => void): () => void
  /** Where the overlay's boxes are, so wiggling over them can wake it. */
  setHitAreas(areas: { rects: { x: number; y: number; width: number; height: number }[]; wiggle: boolean; hold: boolean; menu: boolean }): void
  /** The overlay window was hidden or shown again with the hotkey. */
  onOverlayShown(cb: (shown: boolean) => void): () => void
  /** The global "I have drunk it" hotkey. Only the main window gets it. */
  onDoneKey(cb: () => void): () => void
  onCommand(cb: (cmd: 'interactive' | 'passive' | 'palette' | 'hover' | 'away' | 'arrange') => void): () => void
}

export const desktop: Desktop | undefined = (globalThis as any).ggDesktop
