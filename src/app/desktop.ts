/** API provided by the Electron preload script; absent in a normal browser. */
export interface Desktop {
  platform: string
  setOverlay(visible: boolean): void
  overlayVisible(): Promise<boolean>
  setInteractive(on: boolean): void
  onCommand(cb: (cmd: 'interactive' | 'passive' | 'palette') => void): () => void
}

export const desktop: Desktop | undefined = (globalThis as any).ggDesktop
