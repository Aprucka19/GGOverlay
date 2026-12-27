import { useEffect, useState } from 'preact/hooks'

/** What this computer is set to watch. Kept per computer, never shared as such. */
export interface Config {
  game: string
  screen: boolean
  mates: boolean
}

const KEY = 'gg.detect'
const CHANGED = 'gg-detect-changed'

export const loadConfig = (): Config => {
  try {
    return { game: '', screen: false, mates: false, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { game: '', screen: false, mates: false }
  }
}

/** The settings, kept in step between the app window and the overlay, which both can change them. */
export function useConfig(): [Config, (patch: Partial<Config>) => void] {
  const [config, set] = useState(loadConfig)
  useEffect(() => {
    const reload = () => set(loadConfig())
    addEventListener(CHANGED, reload)
    addEventListener('storage', reload) // the other window
    reload()
    return () => (removeEventListener(CHANGED, reload), removeEventListener('storage', reload))
  }, [])
  const change = (patch: Partial<Config>) => {
    localStorage.setItem(KEY, JSON.stringify({ ...loadConfig(), ...patch }))
    dispatchEvent(new Event(CHANGED))
  }
  return [config, change]
}
