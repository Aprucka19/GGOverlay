/** API provided by the Electron preload script; absent in a normal browser. */
export interface Desktop {
  platform: string
  setOverlay(visible: boolean): void
  overlayVisible(): Promise<boolean>
  setInteractive(on: boolean): void
  quit(): void
  onOverlayChange(cb: (visible: boolean) => void): () => void
  /** Where the overlay's boxes are, so wiggling over them can wake it. */
  setHitAreas(areas: { rects: { x: number; y: number; width: number; height: number }[]; wiggle: boolean; hold: boolean }): void
  onCommand(cb: (cmd: 'interactive' | 'passive' | 'palette' | 'hover') => void): () => void
}

export const desktop: Desktop | undefined = (globalThis as any).ggDesktop
