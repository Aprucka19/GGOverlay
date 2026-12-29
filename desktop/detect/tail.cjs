const fs = require('node:fs')
const { StringDecoder } = require('node:string_decoder')

/**
 * Follows a text log. What is already in the file is passed with `old` true, so a parser can
 * learn where the game is without firing anything. Starts over when the game rotates the log.
 * Polls, because file watching misses appends on some systems. `onRestart` is called before the first
 * line of a new log, whose reader should know nothing of the last. A bad line or a file that is briefly
 * locked costs only itself.
 */
function tail(file, onLine, { intervalMs = 250, onRestart = () => {}, onError = () => {} } = {}) {
  let offset = 0
  let inode = null
  let rest = ''
  let decoder = new StringDecoder('utf8')
  let first = true
  const buffer = Buffer.alloc(1 << 16)

  function poll() {
    let stat
    try {
      stat = fs.statSync(file)
    } catch {
      first = false
      return
    }
    if (stat.ino !== inode || stat.size < offset) {
      if (inode !== null) onRestart()
      inode = stat.ino
      offset = 0
      rest = ''
      decoder = new StringDecoder('utf8')
    }
    if (stat.size > offset) {
      let fd
      try {
        fd = fs.openSync(file, 'r')
        let read
        while ((read = fs.readSync(fd, buffer, 0, buffer.length, offset)) > 0) {
          offset += read
          const lines = (rest + decoder.write(buffer.subarray(0, read))).split('\n')
          rest = lines.pop()
          for (const line of lines)
            try {
              onLine(line.replace(/\r$/, ''), first)
            } catch (error) {
              onError(error)
            }
        }
      } catch (error) {
        // Windows can refuse a file the game is just writing: what is left is read next time.
        onError(error)
        if (fd === undefined) return
      } finally {
        if (fd !== undefined) fs.closeSync(fd)
      }
    }
    first = false
  }

  poll()
  const timer = setInterval(poll, intervalMs)
  return { poll, close: () => clearInterval(timer) }
}

module.exports = { tail }
