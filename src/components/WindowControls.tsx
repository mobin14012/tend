import { Minus, Square, X } from 'lucide-react'
import { getCurrentWindow } from '@tauri-apps/api/window'

export function WindowControls() {
  const appWindow = getCurrentWindow()

  return (
    <div className="window-controls">
      <button
        type="button"
        className="window-control"
        aria-label="Minimize"
        title="Minimize"
        onClick={() => void appWindow.minimize()}
      >
        <Minus size={14} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className="window-control"
        aria-label="Maximize"
        title="Maximize"
        onClick={() => void appWindow.toggleMaximize()}
      >
        <Square size={11} strokeWidth={1.7} />
      </button>
      <button
        type="button"
        className="window-control window-control-close"
        aria-label="Close to tray"
        title="Close to tray"
        onClick={() => void appWindow.close()}
      >
        <X size={14} strokeWidth={1.9} />
      </button>
    </div>
  )
}
