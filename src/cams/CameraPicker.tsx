import { useEffect, useState } from 'preact/hooks'

/** Which of this device's cameras to send, such as OBS Virtual Camera. */
export function CameraPicker({ value, choose }: { value: string; choose: (id: string) => void }) {
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>()
  useEffect(() => {
    const media = navigator.mediaDevices
    if (!media) return
    const list = () => void media.enumerateDevices().then((all) => setCameras(all.filter((d) => d.kind === 'videoinput' && d.deviceId)))
    list()
    // Cameras come and go. Their names can also appear only once the camera has first been allowed.
    media.addEventListener('devicechange', list)
    const again = setTimeout(list, 1500)
    return () => {
      clearTimeout(again)
      media.removeEventListener('devicechange', list)
    }
  }, [value])

  return (
    <label>
      Camera
      <select aria-label="Camera" value={value} onChange={(e) => choose(e.currentTarget.value)}>
        <option value="">System default</option>
        {cameras?.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>)}
        {value && cameras && !cameras.some((c) => c.deviceId === value) && <option value={value}>Chosen camera (not connected)</option>}
      </select>
    </label>
  )
}
