/** What the Electron preload script offers for clips; absent in a normal browser. */
export interface ClipFolder {
  path: string
  /** Picked by the player, not the usual folder in Videos. */
  chosen: boolean
}

export interface DesktopClips {
  platform: string
  /**
   * The id of the screen the game is on; 'display' to ask the system for it instead, as on a Mac;
   * 'blocked' when the system refuses; 'test' under automated tests; or null.
   */
  source(withMic: boolean): Promise<string | null>
  /** Saves a video. True if the chosen folder could not be used and it went to the usual one. */
  write(file: string, data: Uint8Array): Promise<boolean>
  folder(): Promise<ClipFolder>
  /** Asks with the system's folder picker. */
  chooseFolder(): Promise<ClipFolder>
  usualFolder(): Promise<ClipFolder>
  openFolder(): void
  /** The save-clip hotkey is only taken while recording. */
  setArmed(on: boolean): void
  onKey(callback: () => void): () => void
}

export const desktopClips: DesktopClips | undefined = (globalThis as any).ggClips
