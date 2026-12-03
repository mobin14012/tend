import { useEffect, useRef, useState } from 'react'
import {
  CalendarDays,
  Check,
  Flag,
  LoaderCircle,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../lib/api'
import { addDaysToKey, priorityColors, priorityLabels, todayKey } from '../lib/dates'
import type {
  AppData,
  Category,
  Priority,
  Task,
  TaskDraft,
} from '../lib/types'

interface TaskDialogProps {
  task?: Task
  categories: Category[]
  initialTitle?: string
  defaultDueDate?: string | null
  defaultCategoryId?: string | null
  onClose: () => void
  onSaved: (data: AppData) => void
}

const priorities: Priority[] = ['none', 'low', 'medium', 'high']

export function TaskDialog({
  task,
  categories,
  initialTitle = '',
  defaultDueDate = null,
  defaultCategoryId = null,
  onClose,
  onSaved,
}: TaskDialogProps) {
  const [title, setTitle] = useState(task?.title ?? initialTitle)
  const [notes, setNotes] = useState(task?.notes ?? '')
  const [categoryId, setCategoryId] = useState(
    task?.categoryId ?? defaultCategoryId ?? '',
  )
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'none')
  const [dueDate, setDueDate] = useState(task?.dueDate ?? defaultDueDate ?? '')
  const [dueTime, setDueTime] = useState(task?.dueTime ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    titleRef.current?.focus()
    if (task) titleRef.current?.select()
  }, [task])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const save = async () => {
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('Give this task a name first.')
      titleRef.current?.focus()
      return
    }
    const draft: TaskDraft = {
      title: cleanTitle,
      notes: notes.trim(),
      categoryId: categoryId || null,
      priority,
      dueDate: dueDate || null,
      dueTime: dueDate ? dueTime || null : null,
    }
    setBusy(true)
    setError('')
    try {
      const next = task
        ? await api.updateTask(task.id, draft)
        : await api.createTask(draft)
      onSaved(next)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!task) return
    setBusy(true)
    setError('')
    try {
      const next = await api.deleteTask(task.id)
      onSaved(next)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setBusy(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="dialog task-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-dialog-title"
      >
        <header className="dialog-head">
          <div>
            <span className="eyebrow">{task ? 'Make a change' : 'A small next step'}</span>
            <h2 id="task-dialog-title">{task ? 'Edit task' : 'New task'}</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </header>

        <form
          className="dialog-body task-form"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <input
            ref={titleRef}
            className="task-title-input"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              if (error) setError('')
            }}
            placeholder="What needs doing?"
            maxLength={240}
            aria-label="Task title"
          />

          <textarea
            className="task-notes-input"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Add a note (optional)"
            rows={3}
            maxLength={2000}
            aria-label="Task notes"
          />

          <div className="field-grid">
            <label className="field">
              <span className="field-label">List</span>
              <span className="select-wrap">
                <span
                  className="category-dot category-dot-small"
                  style={{
                    backgroundColor:
                      categories.find((category) => category.id === categoryId)?.color ??
                      'var(--text-faint)',
                  }}
                />
                <select
                  value={categoryId}
                  onChange={(event) => setCategoryId(event.target.value)}
                  className="field-control select-control"
                >
                  <option value="">No list</option>
                  {categories.map((category) => (
                    <option value={category.id} key={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </span>
            </label>

            <label className="field">
              <span className="field-label">Due date</span>
              <span className="date-wrap">
                <CalendarDays size={14} className="field-icon" />
                <input
                  type="date"
                  className="field-control date-control"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  aria-label="Due date"
                />
              </span>
            </label>
          </div>

          <div className="date-presets">
            <button type="button" onClick={() => setDueDate(todayKey())}>
              Today
            </button>
            <button
              type="button"
              onClick={() => setDueDate(addDaysToKey(todayKey(), 1))}
            >
              Tomorrow
            </button>
            <button
              type="button"
              onClick={() => setDueDate(addDaysToKey(todayKey(), 7))}
            >
              Next week
            </button>
            {dueDate ? (
              <button
                type="button"
                className="date-clear"
                onClick={() => setDueDate('')}
              >
                Clear
              </button>
            ) : null}
          </div>
          <label className="field">
            <span className="field-label">Time (optional)</span>
            <input type="time" className="field-control date-control" value={dueTime}
              disabled={!dueDate} onChange={(event) => setDueTime(event.target.value)}
              aria-label="Due time" />
          </label>

          <fieldset className="priority-field">
            <legend className="field-label">
              <Flag size={12} />
              Priority
            </legend>
            <div className="priority-options">
              {priorities.map((option) => (
                <button
                  type="button"
                  key={option}
                  className={`priority-option ${priority === option ? 'is-active' : ''}`}
                  onClick={() => setPriority(option)}
                >
                  {option !== 'none' ? (
                    <span
                      className="priority-dot"
                      style={{ backgroundColor: priorityColors[option] }}
                    />
                  ) : (
                    <span className="priority-dash" />
                  )}
                  {priorityLabels[option]}
                  {priority === option ? <Check size={12} className="priority-check" /> : null}
                </button>
              ))}
            </div>
          </fieldset>

          {error ? <p className="inline-error">{error}</p> : null}

          <footer className="dialog-footer task-dialog-footer">
            <div className="dialog-footer-left">
              {task ? (
                confirmDelete ? (
                  <div className="delete-confirm">
                    <span>Delete this task?</span>
                    <button
                      type="button"
                      className="danger-text"
                      onClick={() => void remove()}
                      disabled={busy}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      className="quiet-text"
                      onClick={() => setConfirmDelete(false)}
                      disabled={busy}
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="delete-button"
                    onClick={() => setConfirmDelete(true)}
                    disabled={busy}
                  >
                    <Trash2 size={14} />
                    Delete
                  </button>
                )
              ) : (
                <span className="local-note">Saved locally · synced everywhere</span>
              )}
            </div>
            <div className="dialog-actions">
              <button type="button" className="button-secondary" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="button-primary" disabled={busy}>
                {busy ? (
                  <LoaderCircle size={15} className="spin" />
                ) : task ? null : (
                  <Plus size={15} />
                )}
                {task ? 'Save changes' : 'Add task'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  )
}
