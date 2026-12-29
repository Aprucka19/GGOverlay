/** The parts of clips only the app can do: name the screen to record, save files, hold the hotkey. */
const fs = require('node:fs')
const path = require('node:path')

const KEY = 'CommandOrControl+Shift+S'

/** A plain name, never a path. */
const safe = (name) => {
  const plain = path.basename(String(name)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').slice(0, 80)
  return /^\.*$/.test(plain) ? 'clip' : plain
}

function register({ app, dialog, ipcMain, desktopCapturer, globalShortcut, screen, shell, main, overlay, quiet, note }) {
  const usual = () => process.env.GG_CLIPS_DIR || path.join(app.getPath('videos'), 'GGOverlay Clips')
  // A folder the player picked, say one that a drive app keeps in step with the group. Only the
  // system's own picker sets it, so a page can never choose where files go.
  const choice = () => path.join(app.getPath('userData'), 'clips-folder.json')
  const chosen = () => {
    try {
      const { folder } = JSON.parse(fs.readFileSync(choice(), 'utf8'))
      return typeof folder === 'string' && path.isAbsolute(folder) ? folder : null
    } catch {
      return null
    }
  }
  const folder = () => chosen() ?? usual()
  const where = () => ({ path: folder(), chosen: !!chosen() })
  // Only the main window records.
  const ours = (e) => !!main() && e.sender === main().webContents

  ipcMain.handle('clips:source', async (e) => {
    if (!ours(e)) return null
    if (quiet) return 'test'
    const display = screen.getDisplayMatching((overlay() ?? main()).getBounds())
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
    return (sources.find((s) => s.display_id === String(display.id)) ?? sources[0])?.id ?? null
  })
  ipcMain.handle('clips:folder', (e) => (ours(e) ? where() : null))
  ipcMain.handle('clips:choose', async (e) => {
    if (!ours(e)) return null
    const picked = await dialog.showOpenDialog(main(), { title: 'Save clips to', defaultPath: folder(), properties: ['openDirectory', 'createDirectory'] })
    if (!picked.canceled && picked.filePaths[0]) await fs.promises.writeFile(choice(), JSON.stringify({ folder: picked.filePaths[0] }))
    return where()
  })
  ipcMain.handle('clips:usual', async (e) => {
    if (!ours(e)) return null
    await fs.promises.rm(choice(), { force: true })
    return where()
  })
  /** Resolves to true when the chosen folder could not be used and the file went to the usual one. */
  ipcMain.handle('clips:write', async (e, file, data) => {
    if (!ours(e) || !(data instanceof Uint8Array) || !String(file).endsWith('.mp4')) throw new Error('refused')
    const picked = chosen()
    if (picked) {
      // Not created if missing: a drive that is not there must not become a folder nobody else sees.
      try {
        await fs.promises.writeFile(path.join(picked, safe(file)), data)
        return false
      } catch (error) {
        note(`Clip folder ${picked} could not be used: ${error.code ?? error.message}`)
      }
    }
    await fs.promises.mkdir(usual(), { recursive: true })
    await fs.promises.writeFile(path.join(usual(), safe(file)), data)
    return !!picked
  })
  ipcMain.on('clips:open', async () => {
    if (!chosen()) await fs.promises.mkdir(usual(), { recursive: true })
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
