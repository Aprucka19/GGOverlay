/** Is version `a` ahead of `b`? Plain x.y.z numbers. */
function newer(a, b) {
  const parts = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0)
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

const pickAsset = (assets = [], arch) => assets.find((a) => a.name.endsWith('.dmg') && a.name.includes(`-${arch}-`))

module.exports = { newer, pickAsset }
