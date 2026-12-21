// Draws the app icons from build/logo.png. Run again if the logo changes.
import { chromium } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'

const logo = 'data:image/png;base64,' + readFileSync('build/logo.png').toString('base64')
const browser = await chromium.launch()
const page = await browser.newPage()

const icons = await page.evaluate(async (src) => {
  const img = new Image()
  img.src = src
  await img.decode()
  const probe = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
  const g = probe.getContext('2d')
  g.drawImage(img, 0, 0)
  const { data } = g.getImageData(0, 0, img.width, img.height)
  // Bounds of the artwork; rows and columns holding only a stray pixel or two are ignored.
  const cols = new Array(img.width).fill(0)
  const rows = new Array(img.height).fill(0)
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (x > 40 && x < img.width - 40 && y > 40 && y < img.height - 40 && data[(y * img.width + x) * 4 + 3] > 40) (cols[x]++, rows[y]++)
  const first = (a) => a.findIndex((n) => n > 3)
  const last = (a) => a.length - 1 - first([...a].reverse())
  const box = { x: first(cols), y: first(rows), w: last(cols) - first(cols) + 1, h: last(rows) - first(rows) + 1 }

  const draw = (fill, tile) => {
    const c = Object.assign(document.createElement('canvas'), { width: 1024, height: 1024 })
    const ctx = c.getContext('2d')
    if (tile) {
      const shade = ctx.createLinearGradient(0, 100, 0, 924)
      shade.addColorStop(0, '#2b3042')
      shade.addColorStop(1, '#0e1016')
      ctx.fillStyle = shade
      ctx.beginPath()
      ctx.roundRect(100, 100, 824, 824, 186)
      ctx.fill()
      ctx.clip()
    }
    const scale = fill / Math.max(box.w, box.h)
    const w = box.w * scale
    const h = box.h * scale
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, box.x, box.y, box.w, box.h, (1024 - w) / 2, (1024 - h) / 2, w, h)
    return c.toDataURL('image/png').split(',')[1]
  }
  // macOS wants a rounded tile with a margin; everywhere else the bare logo edge to edge.
  return { mac: draw(800, true), plain: draw(1016, false) }
}, logo)

writeFileSync('build/icon.png', Buffer.from(icons.mac, 'base64'))
writeFileSync('build/icon-win.png', Buffer.from(icons.plain, 'base64'))
writeFileSync('public/icon.png', Buffer.from(icons.plain, 'base64'))
await browser.close()
