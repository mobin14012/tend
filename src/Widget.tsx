import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  ArrowUp,
  ArrowUpRight,
  BookOpenText,
  Check,
  ChevronDown,
  LoaderCircle,
  Mic,
  Plus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { useAppData } from './hooks/useAppData'
import { useTheme } from './hooks/useTheme'
import {
  api,
  listenForCollapseRequest,
  listenForWidgetReset,
} from './lib/api'
import {
  formatDueDate,
  formatUppercaseDate,
  isOverdue,
} from './lib/dates'
import { sortOpenTasks } from './lib/tasks'
import type { Task } from './lib/types'
import { ProgressRing } from './components/ProgressRing'
import { NotesDialog } from './components/NotesDialog'
import { TendMark } from './components/TendMark'
import { VoiceDialog } from './components/VoiceDialog'
import { briefing } from './voice/speech'
import { useSpeech } from './voice/useSpeech'
import { todayKey } from './lib/dates'

export function Widget() {
  const { data, error, setData } = useAppData()
  useTheme(data?.settings.theme)
  const [expanded, setExpanded] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [quickTitle, setQuickTitle] = useState('')
  const [quickBusy, setQuickBusy] = useState(false)
  const [quickError, setQuickError] = useState('')
  const [completing, setCompleting] = useState<Set<string>>(new Set())
  const [showError, setShowError] = useState(false)
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [voiceMessage, setVoiceMessage] = useState('')
  const { status: speechStatus, speak, stop: stopSpeech } = useSpeech()

  const expandedRef = useRef(false)
  const voiceOpenRef = useRef(false)
  const notesOpenRef = useRef(false)
  const collapsingRef = useRef(false)
  const collapseTimer = useRef<number | null>(null)
  const quickInputRef = useRef<HTMLInputElement>(null)
  const notesButtonRef = useRef<HTMLButtonElement>(null)
  const appWindow = getCurrentWindow()

  const dragState = useRef({
    down: false,
    dragged: false,
    startX: 0,
    startY: 0,
    pointerId: -1,
  })
  const suppressExpand = useRef(false)

  const setExpandedState = (value: boolean) => {
    expandedRef.current = value
    setExpanded(value)
  }

  const closeVoice = useCallback(() => {
    voiceOpenRef.current = false
    setVoiceOpen(false)
  }, [])

  const openVoice = useCallback(() => {
    setVoiceMessage('')
    voiceOpenRef.current = true
    setVoiceOpen(true)
  }, [])

  const openNotes = () => {
    if (collapsingRef.current) return
    notesOpenRef.current = true
    setNotesOpen(true)
  }

  const closeNotes = () => {
    notesOpenRef.current = false
    setNotesOpen(false)
    window.requestAnimationFrame(() => notesButtonRef.current?.focus())
  }

  const finishCollapse = useCallback(async () => {
    try {
      await api.collapseWidget()
    } catch (cause) {
      setShowError(true)
      console.error(cause)
    }
    setExpandedState(false)
    setLeaving(false)
    setQuickOpen(false)
    closeVoice()
    setVoiceMessage('')
    stopSpeech()
    collapsingRef.current = false
  }, [closeVoice, stopSpeech])

  const collapse = useCallback(
    (immediate = false) => {
      if (!expandedRef.current || collapsingRef.current || notesOpenRef.current) return
      collapsingRef.current = true
      if (immediate) {
        void finishCollapse()
        return
      }
      setLeaving(true)
      collapseTimer.current = window.setTimeout(() => {
        void finishCollapse()
      }, 140)
    },
    [finishCollapse],
  )

  const expand = useCallback(async () => {
    if (expandedRef.current || collapsingRef.current) return
    setShowError(false)
    try {
      await api.expandWidget()
      setExpandedState(true)
    } catch (cause) {
      setShowError(true)
      console.error(cause)
    }
  }, [])

  useEffect(() => {
    let active = true
    let unlistenCollapse: (() => void) | undefined
    let unlistenReset: (() => void) | undefined

    listenForCollapseRequest(() => {
      if (!voiceOpenRef.current) collapse()
    })
      .then((dispose) => {
        if (active) unlistenCollapse = dispose
        else dispose()
      })
      .catch(console.error)

    listenForWidgetReset(() => {
      if (collapseTimer.current) window.clearTimeout(collapseTimer.current)
      collapsingRef.current = false
      setExpandedState(false)
      setLeaving(false)
      setQuickOpen(false)
      setQuickTitle('')
      closeVoice()
      setVoiceMessage('')
      stopSpeech()
      setCompleting(new Set())
    })
      .then((dispose) => {
        if (active) unlistenReset = dispose
        else dispose()
      })
      .catch(console.error)

    return () => {
      active = false
      unlistenCollapse?.()
      unlistenReset?.()
      if (collapseTimer.current) window.clearTimeout(collapseTimer.current)
    }
  }, [collapse, closeVoice, stopSpeech])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && expandedRef.current && !voiceOpenRef.current && !notesOpenRef.current) {
        event.preventDefault()
        collapse()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [collapse])

  useEffect(() => {
    if (quickOpen) {
      window.setTimeout(() => quickInputRef.current?.focus(), 30)
    }
  }, [quickOpen])

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    suppressExpand.current = false
    dragState.current = {
      down: true,
      dragged: false,
      startX: event.clientX,
      startY: event.clientY,
      pointerId: event.pointerId,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = async (event: ReactPointerEvent<HTMLButtonElement>) => {
    const state = dragState.current
    if (!state.down || state.dragged) return
    const distance = Math.hypot(event.clientX - state.startX, event.clientY - state.startY)
    if (distance < 5) return

    state.dragged = true
    suppressExpand.current = true
    event.preventDefault()
    try {
      await appWindow.startDragging()
      // startDragging returns immediately on Windows, so wait until the
      // native drag has settled before persisting the final orb position.
      let position = await appWindow.outerPosition()
      let stableTicks = 0
      for (let tick = 0; tick < 60; tick += 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 120))
        const next = await appWindow.outerPosition()
        if (next.x === position.x && next.y === position.y) {
          stableTicks += 1
          if (stableTicks >= 2) break
        } else {
          stableTicks = 0
          position = next
        }
      }
      await api.saveWidgetPosition(position.x, position.y)
    } catch (cause) {
      console.error(cause)
    } finally {
      dragState.current.down = false
      dragState.current.dragged = false
    }
  }

  const handlePointerUp = () => {
    const state = dragState.current
    state.down = false
    state.dragged = false
    if (suppressExpand.current) {
      suppressExpand.current = false
      return
    }
    void expand()
  }

  const submitQuickTask = async () => {
    const title = quickTitle.trim()
    if (!title || quickBusy) return
    setQuickBusy(true)
    setQuickError('')
    try {
      const next = await api.createTask({
        title,
        notes: '',
        categoryId: null,
        priority: 'none',
        dueDate: null,
      })
      setData(next)
      setQuickTitle('')
      setQuickOpen(false)
    } catch (cause) {
      setQuickError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setQuickBusy(false)
    }
  }

  const completeTask = (task: Task) => {
    if (completing.has(task.id)) return
    setCompleting((current) => new Set(current).add(task.id))
    window.setTimeout(() => {
      void api
        .setTaskCompleted(task.id, true)
        .then(setData)
        .catch((cause: unknown) => {
          setShowError(true)
          console.error(cause)
        })
        .finally(() =>
          setCompleting((current) => {
            const next = new Set(current)
            next.delete(task.id)
            return next
          }),
        )
    }, 230)
  }

  const openMain = async () => {
    setLeaving(true)
    window.setTimeout(async () => {
      try {
        await api.collapseWidget()
        setExpandedState(false)
        setLeaving(false)
        await api.openMain()
      } catch (cause) {
        setShowError(true)
        console.error(cause)
      }
    }, 100)
  }

  const readToday = async () => {
    try {
      const latest = await api.getAppData()
      setData(latest)
      const summary = briefing(latest.tasks, todayKey(), 'today')
      setVoiceMessage('')
      if (!speak(summary, latest.settings)) setVoiceMessage('Speech playback is unavailable.')
    } catch (cause) {
      setVoiceMessage(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const tasks = data ? sortOpenTasks(data.tasks.filter((task) => !task.completed)) : []
  const done = data ? data.tasks.filter((task) => task.completed).length : 0
  const total = data?.tasks.length ?? 0
  const progress = total === 0 ? 0 : done / total
  const overdueCount = tasks.filter((task) => isOverdue(task.dueDate)).length
  // Keep the draft mounted if the widget is turned off and back on.
  const notesDialog = notesOpen ? (
    <div hidden={!expanded}>
      <NotesDialog active={expanded} onClose={closeNotes} />
    </div>
  ) : null

  if (!expanded) {
    return (
      <div className="widget-stage widget-stage-collapsed">
        <button
          type="button"
          className={`widget-orb ${showError ? 'has-error' : ''}`}
          aria-label="Open Tend widget"
          title={error ? `Tend: ${error}` : 'Open Tend · drag to move'}
          onClick={(event) => { if (event.detail === 0) void expand() }}
          onPointerDown={handlePointerDown}
          onPointerMove={(event) => void handlePointerMove(event)}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            dragState.current.down = false
            dragState.current.dragged = false
          }}
        >
          <span className="widget-orb-halo" aria-hidden="true" />
          <ProgressRing
            progress={progress}
            size={48}
            stroke={1.35}
            className="widget-orb-progress"
            trackOpacity={0.12}
          />
          <span className="widget-orb-face" aria-hidden="true">
            <span className="widget-orb-shine" />
            <Check size={17} strokeWidth={2.4} />
          </span>
          {overdueCount > 0 ? (
            <span className="widget-overdue-dot" title={`${overdueCount} overdue`} />
          ) : null}
          {!data && !error ? (
            <span className="widget-loading-dot" aria-hidden="true" />
          ) : null}
        </button>
        {notesDialog}
      </div>
    )
  }

  return (
    <div className="widget-stage widget-stage-expanded">
      <section
        className={`widget-panel ${leaving ? 'is-leaving' : ''}`}
        aria-label="Tend quick tasks"
        inert={notesOpen}
      >
        <header className="widget-head">
          <div className="widget-head-top">
            <span className="widget-date">{formatUppercaseDate()}</span>
            <div className="widget-head-actions">
              <button
                ref={notesButtonRef}
                type="button"
                className="widget-icon-button widget-notes-button"
                aria-haspopup="dialog"
                onClick={openNotes}
              >
                <BookOpenText size={14} /> Notes
              </button>
              <button type="button" className={`widget-icon-button ${voiceOpen ? 'is-active' : ''}`}
                aria-label="Speak a task" title="Speak a task" onClick={openVoice}>
                <Mic size={15} />
              </button>
              <button
                type="button"
                className={`widget-icon-button ${quickOpen ? 'is-active' : ''}`}
                aria-label="Add a task"
                title="Add a task"
                onClick={() => setQuickOpen((open) => !open)}
              >
                {quickOpen ? <X size={14} /> : <Plus size={16} />}
              </button>
              <button
                type="button"
                className="widget-icon-button"
                aria-label="Collapse widget"
                title="Collapse"
                onClick={() => collapse()}
              >
                <ChevronDown size={16} />
              </button>
            </div>
          </div>

          <div className="widget-title-row">
            <h1>To-do’s</h1>
            <div className="widget-progress">
              <ProgressRing progress={progress} size={34} stroke={1.8}>
                <span className="widget-progress-number">{done}</span>
              </ProgressRing>
              <span className="widget-progress-label">
                {total === 0 ? 'Start small' : `${done} of ${total}`}
              </span>
            </div>
          </div>
        </header>

        {quickOpen ? (
          <form
            className="widget-quick-add"
            onSubmit={(event) => {
              event.preventDefault()
              void submitQuickTask()
            }}
          >
            <input
              ref={quickInputRef}
              value={quickTitle}
              onChange={(event) => {
                setQuickTitle(event.target.value)
                if (quickError) setQuickError('')
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation()
                  setQuickOpen(false)
                }
              }}
              placeholder="What needs doing?"
              maxLength={240}
              aria-label="New task title"
            />
            <button
              type="submit"
              className="widget-quick-submit"
              aria-label="Add task"
              disabled={!quickTitle.trim() || quickBusy}
            >
              {quickBusy ? <LoaderCircle size={13} className="spin" /> : <ArrowUp size={13} />}
            </button>
            {quickError ? <span className="widget-quick-error">{quickError}</span> : null}
          </form>
        ) : null}

        <div className="widget-list">
          {error ? (
            <div className="widget-message">
              <span>Could not load your tasks.</span>
              <small>{error}</small>
            </div>
          ) : tasks.length === 0 ? (
            <div className="widget-empty">
              <span className="widget-empty-mark">
                <TendMark size={34} />
              </span>
              <h2>{total > 0 ? 'All clear.' : 'A little room.'}</h2>
              <p>
                {total > 0
                  ? 'Nothing left on your list. Enjoy the quiet.'
                  : 'Add your first task when you are ready.'}
              </p>
              <button type="button" onClick={() => setQuickOpen(true)}>
                <Plus size={13} />
                Add a task
              </button>
              <button type="button" onClick={openVoice}>
                <Mic size={13} />
                Speak a task
              </button>
            </div>
          ) : (
            tasks.map((task) => {
              const isLeaving = completing.has(task.id)
              return (
                <div
                  key={task.id}
                  className={`widget-task ${isLeaving ? 'is-completing' : ''}`}
                >
                  <button
                    type="button"
                    className="widget-check"
                    aria-label={`Complete ${task.title}`}
                    onClick={() => completeTask(task)}
                    disabled={isLeaving}
                  >
                    <Check size={11} strokeWidth={2.7} />
                  </button>
                  <span className="widget-task-title" title={task.title}>
                    {task.title}
                  </span>
                  {task.dueDate ? (
                    <span
                      className={`widget-task-due ${isOverdue(task.dueDate) ? 'is-overdue' : ''}`}
                    >
                      {formatDueDate(task.dueDate)}
                    </span>
                  ) : null}
                </div>
              )
            })
          )}
        </div>

        <footer className="widget-footer">
          <span className="widget-count">
            {total === 0 ? 'Nothing scheduled' : `${done} of ${total} tasks done`}
          </span>
          {speechStatus !== 'idle' ? (
            <button type="button" className="widget-open-button" aria-label="Stop speech" onClick={stopSpeech}>
              <VolumeX size={12} /> Stop
            </button>
          ) : (
            <button type="button" className="widget-open-button" aria-label="Read today's tasks" onClick={() => void readToday()}>
              <Volume2 size={12} /> Read
            </button>
          )}
          <button
            type="button"
            className="widget-open-button"
            onClick={() => void openMain()}
          >
            Open Tend
            <ArrowUpRight size={13} />
          </button>
        </footer>
        {voiceMessage ? <p className="widget-voice-error" role="alert">{voiceMessage}</p> : null}
      </section>
      {notesDialog}
      {voiceOpen && data ? <VoiceDialog data={data} onSaved={setData}
        onClose={closeVoice} onSpeak={(text) => { speak(text, data.settings) }}
        onViewDate={() => {}} /> : null}
    </div>
  )
}
