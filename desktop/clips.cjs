/** The parts of clips only the app can do: name the screen to record, save files, hold the hotkey. */
const fs = require('node:fs')
const path = require('node:path')

const KEY = 'CommandOrControl+Shift+S'

/** A plain name, never a path. */
const safe = (name) => {
  const plain = path.basename(String(name)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').slice(0, 80)
  return /^\.*$/.test(plain) ? 'clip' : plain
}

function register({ app, ipcMain, desktopCapturer, globalShortcut, screen, shell, main, overlay, quiet, note }) {
  const folder = () => process.env.GG_CLIPS_DIR || path.join(app.getPath('videos'), 'GGOverlay Clips')
  // Only the main window records.
  const ours = (e) => !!main() && e.sender === main().webContents

  ipcMain.handle('clips:source', async (e) => {
    if (!ours(e)) return null
    if (quiet) return 'test'
    const display = screen.getDisplayMatching((overlay() ?? main()).getBounds())
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
    return (sources.find((s) => s.display_id === String(display.id)) ?? sources[0])?.id ?? null
  })
  ipcMain.handle('clips:write', async (e, dir, file, data) => {
    if (!ours(e) || !(data instanceof Uint8Array) || !String(file).endsWith('.mp4')) throw new Error('refused')
    // No folder name means the clips folder itself.
    const into = dir ? path.join(folder(), safe(dir)) : folder()
    await fs.promises.mkdir(into, { recursive: true })
    await fs.promises.writeFile(path.join(into, safe(file)), data)
  })
  ipcMain.on('clips:open', async () => {
    await fs.promises.mkdir(folder(), { recursive: true })
    shell.openPath(folder())
  })
  let armed = false
  ipcMain.on('clips:armed', (e, on) => {
    if (!ours(e) || armed === !!on) return
    armed = !!on
    if (quiet) return
    if (!armed) return globalShortcut.unregister(KEY)
    if (!globalShortcut.register(KEY, () => main()?.webContents.send('clips:key'))) note(`Shortcut ${KEY} is taken by another app`)
  })
}

module.exports = { register, safe }
