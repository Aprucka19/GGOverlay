import { useEffect, useRef } from 'preact/hooks'

export function Video({ stream, mirror }: { stream: MediaStream; mirror: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream
  }, [stream])
  return <video ref={ref} class={mirror ? 'mirror' : ''} autoPlay playsInline muted />
}
