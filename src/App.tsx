import { getCurrentWindow } from '@tauri-apps/api/window'
import { MainApp } from './MainApp'
import { Widget } from './Widget'

function getWindowMode(): 'main' | 'widget' {
  const query = new URLSearchParams(window.location.search).get('window')
  if (query === 'widget' || query === 'main') return query

  try {
    return getCurrentWindow().label === 'widget' ? 'widget' : 'main'
  } catch {
    return 'main'
  }
}

export default function App() {
  const mode = getWindowMode()
  document.documentElement.dataset.window = mode
  return mode === 'widget' ? <Widget /> : <MainApp />
}
