import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Moon, Plus, Settings2, Sun } from 'lucide-react'
import { useAppData } from './hooks/useAppData'
import { useTheme } from './hooks/useTheme'
import { api } from './lib/api'
import {
  addDaysToKey,
  formatLongDate,
  formatUppercaseDate,
  isOverdue,
  todayKey,
} from './lib/dates'
import { tasksForView, todayProgress, type ViewId } from './lib/tasks'
import type { Task } from './lib/types'
import { CaptureBar } from './components/CaptureBar'
import { EmptyState } from './components/EmptyState'
import { ProgressRing } from './components/ProgressRing'
import { SettingsDialog } from './components/SettingsDialog'
import { Sidebar } from './components/Sidebar'
import { TaskDialog } from './components/TaskDialog'
import { TaskRow } from './components/TaskRow'
import { TendMark } from './components/TendMark'
import { WindowControls } from './components/WindowControls'

type DialogState =
  | { kind: 'new'; title?: string; task?: undefined }
  | { kind: 'edit'; task: Task; title?: undefined }
  | null

export function MainApp() {
  const { data, error, setData, reload } = useAppData()
  const theme = useTheme(data?.settings.theme)
  const [view, setView] = useState<ViewId>('today')
  const [dialog, setDialog] = useState<DialogState>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsFocusLists, setSettingsFocusLists] = useState(false)
  const [widgetBusy, setWidgetBusy] = useState(false)
  const [leavingIds, setLeavingIds] = useState<Set<string>>(new Set())
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimer = useRef<number | null>(null)

  const notify = useCallback((message: string | null) => {
    setNotice(message)
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current)
    if (message) {
      noticeTimer.current = window.setTimeout(() => setNotice(null), 3600)
    }
  }, [])

  useEffect(
    () => () => {
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current)
    },
    [],
  )

  useEffect(() => {
    if (!data) return
    if (view.startsWith('category:')) {
      const id = view.slice('category:'.length)
      if (!data.categories.some((category) => category.id === id)) setView('all')
    }
  }, [data, view])

  const selectedCategory =
    view.startsWith('category:')
      ? data?.categories.find((category) => category.id === view.slice(9))
      : undefined

  const heading = getHeading(view, selectedCategory?.name)

  const defaultTaskFields = () => {
    if (view === 'today') return { dueDate: todayKey() }
    if (view === 'upcoming') return { dueDate: addDaysToKey(todayKey(), 1) }
    if (view.startsWith('category:')) {
      return { categoryId: view.slice('category:'.length) }
    }
    return {}
  }

  const openNewTask = useCallback(
    (title?: string) => setDialog({ kind: 'new', title }),
    [],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
        if (dialog || settingsOpen) return
        event.preventDefault()
        openNewTask()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dialog, settingsOpen, openNewTask])

  if (error && !data) {
    return (
      <div className="app-window app-window-error">
        <div className="boot-state">
          <TendMark size={40} />
          <h1>Tend could not open.</h1>
          <p>{error}</p>
          <button type="button" className="button-primary" onClick={() => void reload()}>
            Try again
          </button>
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="app-window">
        <div className="boot-state boot-state-loading">
          <TendMark size={40} />
          <span className="boot-line" />
          <span className="boot-line boot-line-short" />
        </div>
      </div>
    )
  }

  const tasks = tasksForView(data.tasks, view)
  const totalOpen = data.tasks.filter((task) => !task.completed).length
  const completed = data.tasks.length - totalOpen
  const overallProgress = data.tasks.length === 0 ? 0 : completed / data.tasks.length
  const today = todayProgress(data.tasks)
  const overdue = tasks.filter((task) => isOverdue(task.dueDate)).length
  const categoryById = new Map(data.categories.map((category) => [category.id, category]))
  const newTaskDefaults = defaultTaskFields()

  const handleQuickCreate = async (title: string) => {
    const defaults = defaultTaskFields()
    const next = await api.createTask({
      title,
      notes: '',
      categoryId: defaults.categoryId ?? null,
      priority: 'none',
      dueDate: defaults.dueDate ?? null,
    })
    setData(next)
  }

  const handleToggle = (task: Task) => {
    if (leavingIds.has(task.id)) return

    if (task.completed) {
      void api
        .setTaskCompleted(task.id, false)
        .then(setData)
        .catch((cause: unknown) =>
          notify(cause instanceof Error ? cause.message : String(cause)),
        )
      return
    }

    setLeavingIds((current) => new Set(current).add(task.id))
    window.setTimeout(() => {
      void api
        .setTaskCompleted(task.id, true)
        .then(setData)
        .catch((cause: unknown) =>
          notify(cause instanceof Error ? cause.message : String(cause)),
        )
        .finally(() =>
          setLeavingIds((current) => {
            const next = new Set(current)
            next.delete(task.id)
            return next
          }),
        )
    }, 220)
  }

  const handleWidgetToggle = async (enabled: boolean) => {
    setWidgetBusy(true)
    try {
      const next = await api.updateSettings({ widgetEnabled: enabled })
      setData(next)
      notify(enabled ? 'Floating widget restored.' : 'Floating widget hidden. Tasks are safe.')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setWidgetBusy(false)
    }
  }

  const toggleQuickTheme = async () => {
    try {
      const next = await api.updateSettings({ theme: theme === 'dark' ? 'light' : 'dark' })
      setData(next)
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const openSettings = (focusLists = false) => {
    setSettingsFocusLists(focusLists)
    setSettingsOpen(true)
  }

  const renderEmpty = () => {
    if (view === 'completed') return <EmptyState kind="completed" />
    const kind =
      view === 'today' || view === 'upcoming' || view === 'all'
        ? view
        : 'category'
    return <EmptyState kind={kind} onAdd={() => openNewTask()} />
  }

  return (
    <div className="app-window">
      <div className="app-ambient app-ambient-one" aria-hidden="true" />
      <div className="app-ambient app-ambient-two" aria-hidden="true" />
      <div className="app-noise" aria-hidden="true" />

      <header className="titlebar">
        <div className="titlebar-drag-layer" data-tauri-drag-region />
        <div className="titlebar-brand">
          <TendMark size={25} />
          <span className="titlebar-wordmark">tend</span>
        </div>
        <div className="titlebar-center" data-tauri-drag-region>
          <span className="titlebar-local-dot" />
          Local workspace
        </div>
        <div className="titlebar-actions">
          <button
            type="button"
            className="titlebar-icon-button"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={() => void toggleQuickTheme()}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            type="button"
            className="titlebar-icon-button"
            aria-label="Open settings"
            title="Settings"
            onClick={() => openSettings(false)}
          >
            <Settings2 size={15} />
          </button>
          <span className="titlebar-divider" />
          <WindowControls />
        </div>
      </header>

      <div className="app-layout">
        <Sidebar
          data={data}
          view={view}
          widgetBusy={widgetBusy}
          onView={setView}
          onWidgetToggle={(enabled) => void handleWidgetToggle(enabled)}
          onOpenSettings={openSettings}
        />

        <main className="content">
          <div className="content-inner" key={view}>
            <header className="view-head">
              <div className="view-head-copy">
                <span className="eyebrow">{heading.eyebrow}</span>
                <div className="view-title-row">
                  <h1>{heading.title}</h1>
                  <span className="view-count">{tasks.length}</span>
                </div>
                <p className="view-description">{heading.description}</p>
              </div>

              <div className="view-head-actions">
                <div className="header-progress" aria-label="Overall completion">
                  <ProgressRing progress={overallProgress} size={44} stroke={2.2}>
                    <span className="header-progress-number">
                      {data.tasks.length === 0 ? '—' : `${Math.round(overallProgress * 100)}`}
                    </span>
                  </ProgressRing>
                  <div className="header-progress-copy">
                    <span>{completed} of {data.tasks.length} done</span>
                    <small>{today.total > 0 ? `${today.done} today` : `${totalOpen} open`}</small>
                  </div>
                </div>
                <button
                  type="button"
                  className="button-primary new-task-button"
                  onClick={() => openNewTask()}
                >
                  <Plus size={15} />
                  New task
                </button>
              </div>
            </header>

            {view !== 'completed' ? (
              <CaptureBar
                placeholder={capturePlaceholder(view, selectedCategory?.name)}
                onCreate={handleQuickCreate}
                onDetails={(title) => openNewTask(title)}
              />
            ) : null}

            <div className="task-section-head">
              <span>
                {view === 'completed' ? 'FINISHED' : 'TO DO'}
                <span className="task-section-count">({tasks.length})</span>
              </span>
              <span className="task-section-sort">
                {view === 'completed' ? 'Most recent first' : overdue > 0 ? `${overdue} overdue` : 'By due date'}
              </span>
            </div>

            {tasks.length === 0 ? (
              renderEmpty()
            ) : (
              <div className="task-list" aria-live="polite">
                {tasks.map((task, index) => (
                  <div
                    key={task.id}
                    className="task-row-wrap"
                    style={{ animationDelay: `${Math.min(index, 8) * 26}ms` }}
                  >
                    <TaskRow
                      task={task}
                      category={task.categoryId ? categoryById.get(task.categoryId) : undefined}
                      leaving={leavingIds.has(task.id)}
                      onToggle={handleToggle}
                      onEdit={(selected) => setDialog({ kind: 'edit', task: selected })}
                    />
                  </div>
                ))}
              </div>
            )}

            {view === 'today' && tasks.length > 0 && tasks.every((task) => !task.completed) ? (
              <p className="view-footnote">
                <span className="footnote-orbit" />
                A little progress counts. Everything else can wait.
              </p>
            ) : null}
          </div>
        </main>
      </div>

      {dialog?.kind === 'new' ? (
        <TaskDialog
          categories={data.categories}
          initialTitle={dialog.title}
          defaultDueDate={newTaskDefaults.dueDate ?? null}
          defaultCategoryId={newTaskDefaults.categoryId ?? null}
          onClose={() => setDialog(null)}
          onSaved={setData}
        />
      ) : null}

      {dialog?.kind === 'edit' ? (
        <TaskDialog
          task={dialog.task}
          categories={data.categories}
          onClose={() => setDialog(null)}
          onSaved={setData}
        />
      ) : null}

      {settingsOpen ? (
        <SettingsDialog
          data={data}
          focusLists={settingsFocusLists}
          onClose={() => setSettingsOpen(false)}
          onSaved={setData}
        />
      ) : null}

      {notice ? (
        <div className="toast" role="status">
          <span className="toast-icon">
            <Check size={12} />
          </span>
          {notice}
        </div>
      ) : null}
    </div>
  )
}

function getHeading(view: ViewId, categoryName?: string) {
  if (view === 'today') {
    return {
      eyebrow: formatUppercaseDate(),
      title: 'Today',
      description: 'The day, at a glance.',
    }
  }
  if (view === 'upcoming') {
    return {
      eyebrow: 'LOOKING AHEAD',
      title: 'Upcoming',
      description: 'A little foresight, without the noise.',
    }
  }
  if (view === 'completed') {
    return {
      eyebrow: 'YOUR HISTORY',
      title: 'Completed',
      description: 'Proof of progress. Quietly kept.',
    }
  }
  if (view.startsWith('category:')) {
    return {
      eyebrow: 'LIST',
      title: categoryName ?? 'List',
      description: formatLongDate(),
    }
  }
  return {
    eyebrow: 'EVERYTHING OPEN',
    title: 'All tasks',
    description: 'Every loose end in one calm place.',
  }
}

function capturePlaceholder(view: ViewId, categoryName?: string): string {
  if (view === 'today') return 'Add a task for today…'
  if (view === 'upcoming') return 'Add something for tomorrow…'
  if (view.startsWith('category:')) {
    return categoryName ? `Add to ${categoryName}…` : 'Add to this list…'
  }
  return 'Add a task…'
}
