const CHOICES = [
  [0.5, 'Lightweight ½×'],
  [0.75, 'Easy ¾×'],
  [1, 'Normal 1×'],
  [1.5, 'Heavy 1½×'],
  [2, 'Legend 2×'],
] as const

export function Modifier({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <label>
      Drinking strength
      <select value={value} onChange={(e) => onChange(Number(e.currentTarget.value))}>
        {CHOICES.map(([v, label]) => <option value={v}>{label}</option>)}
        {!CHOICES.some(([v]) => v === value) && <option value={value}>{value}×</option>}
      </select>
    </label>
  )
}
