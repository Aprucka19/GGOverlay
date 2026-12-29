/** What the Electron preload script offers for clips; absent in a normal browser. */
export interface DesktopClips {
  platform: string
  /** The id of the screen the game is on, 'test' under automated tests, or null. */
  source(): Promise<string | null>
  /** Saves a file into a clip's folder. */
  write(folder: string, file: string, data: Uint8Array): Promise<void>
  openFolder(): void
  /** The save-clip hotkey is only taken while recording. */
  setArmed(on: boolean): void
  onKey(callback: () => void): () => void
}

export const desktopClips: DesktopClips | undefined = (globalThis as any).ggClips
