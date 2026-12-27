import { desktop } from '../desktop'
import type { Settings } from '../store'

const ACCENTS = ['#ffb020', '#4fc3f7', '#7ee787', '#ff6b9d', '#c792ea', '#ff5d5d']

/** `strip`: this game rests as a top strip, so the corner choices do not apply. */
export function OverlaySettings({ settings: s, change, strip }: { settings: Settings; change: (p: Partial<Settings>) => void; strip?: boolean }) {
  const mod = desktop?.platform === 'darwin' ? '⌘⇧' : 'Ctrl+Shift+'
  return (
    <div class="settings">
      {!strip && (
      <label>
        Corner
        <select value={s.corner} onChange={(e) => change({ corner: e.currentTarget.value as Settings['corner'], offsetX: 16, offsetY: 16 })}>
          <option value="tl">Top left</option>
          <option value="tr">Top right</option>
          <option value="bl">Bottom left</option>
          <option value="br">Bottom right</option>
        </select>
      </label>
      )}
      <label>
        Size {Math.round(s.scale * 100)}%
        <input type="range" min="0.6" max="1.8" step="0.05" value={s.scale} onInput={(e) => change({ scale: Number(e.currentTarget.value) })} />
      </label>
      <label>
        Opacity {Math.round(s.opacity * 100)}%
        <input type="range" min="0.2" max="1" step="0.05" value={s.opacity} onInput={(e) => change({ opacity: Number(e.currentTarget.value) })} />
      </label>
      <label>
        Accent colour
        <input type="color" value={s.accent} onInput={(e) => change({ accent: e.currentTarget.value })} />
      </label>
      {/* The system colour picker would open behind the overlay, so it offers these there. */}
      <div class="swatches" role="group" aria-label="Accent colours">
        {ACCENTS.map((c) => (
          <button key={c} aria-label={`Accent ${c}`} aria-pressed={s.accent === c} style={{ background: c }} onClick={() => change({ accent: c })} />
        ))}
      </div>
      {!strip && (
      <label class="check">
        <input type="checkbox" checked={s.compact} onChange={(e) => change({ compact: e.currentTarget.checked })} /> Scores only when locked
      </label>
      )}
      <label class="check">
        <input type="checkbox" checked={s.wiggle} onChange={(e) => change({ wiggle: e.currentTarget.checked })} /> Wiggle the mouse over the overlay to use it
      </label>
      <p class="muted">
        Wiggle over the panel or cameras to wake the overlay, then click, drag and resize; ✥ Arrange and ⚙️ are there
        too. Move away and it goes back to sleep.
      </p>
      <p class="muted">
        Games that lock the cursor (most shooters) stop the wiggle: use the keys (<kbd>{mod}K</kbd> quick rules,{' '}
        <kbd>{mod}G</kbd> unlock, <kbd>{mod}H</kbd> hide), the tray menu or this window. Run your game in borderless or
        windowed mode; exclusive fullscreen covers all overlays.
      </p>
    </div>
  )
}
