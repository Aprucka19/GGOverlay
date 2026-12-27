import { act } from '../app/controller'
import { desktop } from '../app/desktop'

/** Listens for the global Done hotkey. Returns the function that stops listening. */
export const onDoneKey = () => desktop?.onDoneKey(() => act({ type: 'done' }))
