export type NowPlaying =
  | { status: 'closed' | 'stopped' | 'denied' | 'error' }
  | {
      status: 'playing' | 'paused'
      title: string
      artist: string
      album: string
      durationMs: number
      positionMs: number
      volume: number
      art: string
    }

/** Provided by the Electron preload script on macOS; absent elsewhere. */
export interface SpotifyControl {
  read(): Promise<NowPlaying>
  command(name: 'playpause' | 'next' | 'previous' | 'seek' | 'volume', value?: number): Promise<NowPlaying>
}

export const spotify: SpotifyControl | undefined = (globalThis as any).ggSpotify
