import { Component, type ComponentChildren } from 'preact'

const TRIES = 5

/**
 * If something on screen breaks, draws it again instead of leaving a blank window: the game itself
 * lives outside what is drawn. Gives up after a few tries in a row and says so.
 */
export class Safe extends Component<{ children: ComponentChildren }, { broken: boolean }> {
  state = { broken: false }
  tries = 0
  timer?: ReturnType<typeof setTimeout>

  componentDidCatch(error: unknown) {
    console.error('screen failed', error instanceof Error ? error.stack : error)
    this.setState({ broken: true })
    if (++this.tries > TRIES) return
    this.timer = setTimeout(() => {
      this.setState({ broken: false })
      this.timer = setTimeout(() => (this.tries = 0), 30_000)
    }, 300 * this.tries)
  }
  componentWillUnmount() {
    clearTimeout(this.timer)
  }
  render() {
    if (!this.state.broken) return this.props.children
    return this.tries > TRIES ? <p class="notice">Something went wrong here. Restart GGOverlay to carry on; your game is saved.</p> : null
  }
}
