import { render } from 'preact'
import { Player } from './Player.tsx'
import { Host } from './Host.tsx'
import { Board } from './Board.tsx'
import { Recap } from './Recap.tsx'
import { hush, setSurface, setSurfaceGain } from './sound.ts'

function harden() {
  document.documentElement.classList.add('phone')
  const typing = (e: Event) => e.target instanceof Element && !!e.target.closest('input, textarea')
  const control = (e: Event) => e.target instanceof Element && !!e.target.closest('button, a, input, select, textarea, label, .poker-sheet__stops')
  for (const type of ['gesturestart', 'gesturechange', 'gestureend'])
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false })
  let lastTap = 0
  document.addEventListener('touchend', (e) => {
    if (e.touches.length > 0 || control(e)) { lastTap = 0; return }
    const now = performance.now()
    if (now - lastTap < 400 && e.cancelable) e.preventDefault()
    lastTap = now
  }, { passive: false })
  document.addEventListener('contextmenu', (e) => { if (!typing(e)) e.preventDefault() })
}

function App() {
  const path = location.pathname
  if (path === '/host') {
    setSurface(null)
    return <Host />
  }
  if (path === '/board') return <Board />
  if (path === '/recap') return <Recap />
  setSurface('phone')
  setSurfaceGain(0.5)
  return <Player />
}

if (!['/host', '/board', '/recap'].includes(location.pathname)) harden()
if (window.parent !== window) window.addEventListener('message', (e) => {
  if (e.origin === location.origin && e.data?.type === 'seat-mute') hush(!!e.data.on)
})
render(<App />, document.getElementById('app')!)
