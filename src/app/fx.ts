let audio: AudioContext | null = null

/** A short two-note chime, synthesised so there are no sound files. */
export function chime() {
  try {
    audio ??= new AudioContext()
    void audio.resume()
    for (const [i, hz] of [660, 880].entries()) {
      const osc = audio.createOscillator()
      const gain = audio.createGain()
      const at = audio.currentTime + i * 0.12
      osc.type = 'triangle'
      osc.frequency.value = hz
      gain.gain.setValueAtTime(0.12, at)
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.25)
      osc.connect(gain).connect(audio.destination)
      osc.start(at)
      osc.stop(at + 0.26)
    }
  } catch {
    /* no audio device */
  }
}

export function buzz() {
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([120, 60, 120])
}
