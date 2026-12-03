import { useRef, useState } from 'react'
import { ArrowUp, LoaderCircle, Mic, Plus, SlidersHorizontal } from 'lucide-react'

interface CaptureBarProps {
  placeholder?: string
  onCreate: (title: string) => Promise<void>
  onDetails: (title: string) => void
  onVoice: () => void
}

export function CaptureBar({
  placeholder = 'Add a task…',
  onCreate,
  onDetails,
  onVoice,
}: CaptureBarProps) {
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const submit = async () => {
    const clean = title.trim()
    if (!clean || busy) return
    setBusy(true)
    setError('')
    try {
      await onCreate(clean)
      setTitle('')
      inputRef.current?.focus()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="capture-wrap">
      <form
        className="capture-bar"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <span className="capture-plus" aria-hidden="true">
          {busy ? <LoaderCircle size={16} className="spin" /> : <Plus size={17} />}
        </span>
        <input
          ref={inputRef}
          id="quick-capture"
          className="capture-input"
          value={title}
          maxLength={240}
          onChange={(event) => {
            setTitle(event.target.value)
            if (error) setError('')
          }}
          placeholder={placeholder}
          aria-label="New task title"
          autoComplete="off"
        />
        <kbd className="capture-hint">↵</kbd>
        <button type="button" className="capture-detail-button" aria-label="Speak a task" title="Speak a task"
          onClick={onVoice}><Mic size={16} /></button>
        <button
          type="button"
          className="capture-detail-button"
          title="Add with details"
          aria-label="Add with details"
          onClick={() => onDetails(title)}
        >
          <SlidersHorizontal size={14} />
        </button>
        <button
          type="submit"
          className="capture-submit"
          aria-label="Add task"
          title="Add task"
          disabled={!title.trim() || busy}
        >
          <ArrowUp size={15} strokeWidth={2.2} />
        </button>
      </form>
      {error ? <p className="inline-error capture-error">{error}</p> : null}
    </div>
  )
}
