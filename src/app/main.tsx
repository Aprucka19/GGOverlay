import { render } from 'preact'
import { App } from './App'
import { Overlay } from '../overlay/Overlay'
import './styles.css'

const overlay = new URLSearchParams(location.search).get('view') === 'overlay'
if (overlay) document.documentElement.classList.add('overlay')
render(overlay ? <Overlay /> : <App />, document.getElementById('app')!)
