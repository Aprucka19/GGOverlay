import { render } from 'preact'
import { App } from './App'
import { Safe } from './Safe'
import { Overlay } from '../overlay/Overlay'
import { startClips } from '../clips/clips'
import { fetchServerSounds } from '../sounds/clips'
import './styles.css'

const overlay = new URLSearchParams(location.search).get('view') === 'overlay'
if (overlay) document.documentElement.classList.add('overlay')
// One window is enough to fetch them; the other hears when they land.
if (!overlay) void fetchServerSounds()
// The main window owns the room, so it does the recording too.
if (!overlay) startClips()
render(<Safe>{overlay ? <Overlay /> : <App />}</Safe>, document.getElementById('app')!)
