import { useEffect, useRef, useState } from 'preact/hooks'

/** True for a few seconds after `value` changes, to preview a setting while it is being adjusted. */
export function useJustChanged(value: string, ms = 3000) {
  const last = useRef(value)
  const [changed, setChanged] = useState(false)
  useEffect(() => {
    if (last.current === value) return
    last.current = value
    setChanged(true)
    const timer = setTimeout(() => setChanged(false), ms)
    return () => clearTimeout(timer)
  }, [value])
  return changed
}
