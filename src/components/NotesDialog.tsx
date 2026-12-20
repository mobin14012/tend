import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpenText, Check, LoaderCircle, Plus, Trash2, X } from 'lucide-react'
import { api } from '../lib/api'
import type { Note } from '../lib/types'

interface Props {
  active?: boolean
  onClose: () => void
}

export function NotesDialog({ active = true, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const [notes, setNotes] = useState<Note[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const selected = notes.find((note) => note.id === selectedId)
  const dirty = editing && (selected
    ? title !== selected.title || body !== selected.body
    : Boolean(title || body))
  const canLeave = () => !dirty || window.confirm('Discard your unsaved note changes?')
  const requestClose = () => { if (!busy && canLeave()) onClose() }
  const showNotes = useCallback((items: Note[]) => {
    setNotes(items)
    if (items[0]) {
      setSelectedId(items[0].id)
      setTitle(items[0].title)
      setBody(items[0].body)
      setEditing(true)
    }
  }, [])

  useEffect(() => {
    let active = true
    void api.listNotes().then((items) => {
      if (active) showNotes(items)
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause))
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [showNotes])

  const retry = async () => {
    setLoading(true)
    setError('')
    try {
      showNotes(await api.listNotes())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (active) dialogRef.current?.focus()
  }, [active])

  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      requestClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const choose = (note: Note) => {
    if (busy || note.id === selectedId || !canLeave()) return
    setSelectedId(note.id)
    setTitle(note.title)
    setBody(note.body)
    setEditing(true)
    setConfirmDelete(false)
    setError('')
  }

  const newNote = () => {
    if (busy || !canLeave()) return
    setSelectedId(null)
    setTitle('')
    setBody('')
    setEditing(true)
    setConfirmDelete(false)
    setError('')
  }

  const save = async () => {
    if (busy || !editing) return
    if (!title.trim()) {
      setError('Give this note a title before saving.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const saved = await api.saveNote(selected ?? null, title, body)
      setNotes((items) => [saved, ...items.filter((note) => note.id !== saved.id)])
      setSelectedId(saved.id)
      setTitle(saved.title)
      setBody(saved.body)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (busy || !selected) return
    setBusy(true)
    setError('')
    try {
      await api.deleteNote(selected)
      const remaining = notes.filter((note) => note.id !== selected.id)
      setNotes(remaining)
      setSelectedId(remaining[0]?.id ?? null)
      setTitle(remaining[0]?.title ?? '')
      setBody(remaining[0]?.body ?? '')
      setEditing(Boolean(remaining[0]))
      setConfirmDelete(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) requestClose()
    }}>
      <div ref={dialogRef} className="dialog notes-dialog" role="dialog" aria-modal="true"
        aria-labelledby="notes-title" tabIndex={-1}>
        <header className="dialog-head">
          <div><span className="eyebrow">Keep what matters close</span><h2 id="notes-title">Notes</h2></div>
          <button type="button" className="icon-button" aria-label="Close notes" onClick={requestClose}><X size={17} /></button>
        </header>
        <div className="notes-layout">
          <aside className="notes-index" aria-label="Saved notes">
            <button type="button" className="button-secondary notes-new" disabled={busy || loading} onClick={newNote}>
              <Plus size={15} /> New note
            </button>
            {loading ? <p className="notes-placeholder"><LoaderCircle size={15} className="spin" /> Loading notes…</p> : null}
            {!loading && !notes.length ? <p className="notes-placeholder">No notes yet. Start with a title and a few lines.</p> : null}
            {!loading && error && !editing ? <button type="button" className="quiet-text" onClick={() => void retry()}>Retry loading</button> : null}
            {notes.map((note) => (
              <button type="button" key={note.id} disabled={busy} onClick={() => choose(note)}
                className={`notes-index-item ${selectedId === note.id ? 'is-active' : ''}`}>
                <strong>{note.title}</strong>
                <span>{note.body.split('\n').find((line) => line.trim()) ?? 'Empty note'}</span>
              </button>
            ))}
          </aside>
          <section className="notes-editor" aria-label="Note editor">
            {editing ? <>
              <label className="field-label" htmlFor="note-title-input">Title</label>
              <input id="note-title-input" className="task-title-input" maxLength={120}
                autoFocus
                value={title} onChange={(event) => setTitle(event.target.value)}
                placeholder="A name you'll remember" disabled={busy} />
              <label className="field-label" htmlFor="note-body-input">Note</label>
              <textarea id="note-body-input" className="task-notes-input notes-body-input"
                maxLength={20_000} value={body} onChange={(event) => setBody(event.target.value)}
                placeholder="Write here. Links and text stay on this computer." disabled={busy} />
              <div className="notes-actions">
                {selected ? (confirmDelete ? <div className="notes-delete-confirm">
                  <span>Delete this note permanently?</span>
                  <button type="button" className="danger-text" disabled={busy} onClick={() => void remove()}>Delete</button>
                  <button type="button" className="quiet-text" onClick={() => setConfirmDelete(false)}>Keep</button>
                </div> : <button type="button" className="quiet-text notes-delete" disabled={busy}
                  onClick={() => setConfirmDelete(true)}><Trash2 size={13} /> Delete note</button>) : null}
                <span className="notes-save-state" role="status">{dirty ? 'Unsaved changes' : selected ? 'Saved locally' : ''}</span>
                <button type="button" className="button-primary" disabled={busy || !title.trim() || !dirty}
                  onClick={() => void save()}>{busy ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} Save note</button>
              </div>
            </> : <div className="notes-editor-empty">
              <BookOpenText size={27} />
              <h3>A place for useful things.</h3>
              <p>Save text, links, and ideas separately from your tasks.</p>
              <button type="button" className="button-primary" autoFocus disabled={loading} onClick={newNote}><Plus size={14} /> New note</button>
            </div>}
            {error ? <p className="inline-error" role="alert">{error}</p> : null}
            <p className="notes-privacy">Stored in Tend's local database. Not encrypted — don't save passwords or recovery codes here.</p>
          </section>
        </div>
      </div>
    </div>
  )
}
