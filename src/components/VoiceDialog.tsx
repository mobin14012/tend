import { useEffect, useRef, useState } from 'react'
import { Check, LoaderCircle, Mic, Square, X } from 'lucide-react'
import { api, draftFromTask, emptyDraft } from '../lib/api'
import { formatDueDate } from '../lib/dates'
import type { AppData, Task } from '../lib/types'
import { startRecording, type Recording } from '../voice/audioCapture'
import { parseVoiceCommand, type VoiceCommand } from '../voice/commandParser'
import { briefing, findTasks } from '../voice/speech'

type Stage = 'idle' | 'permission' | 'recording' | 'transcribing' | 'interpreting' | 'review' | 'saving' | 'success' | 'error'

interface Props {
  data: AppData
  onSaved: (next: AppData) => void
  onClose: () => void
  onSpeak: (text: string) => void
  onViewDate: (date: string) => void
}

function description(command: VoiceCommand): string {
  switch (command.intent) {
    case 'add_task': return `Add “${command.taskTitle}”${command.targetDate ? ` to ${command.targetDate}` : ' without a date'}${command.targetTime ? ` at ${command.targetTime}` : ''}.`
    case 'list_tasks': return `Read pending tasks for ${command.targetDate}${command.categoryReference ? ` in ${command.categoryReference}` : ''}.`
    case 'complete_task': return `Complete “${command.taskReference}”.`
    case 'move_task': return `Move “${command.taskReference}” to ${command.targetDate}.`
    case 'delete_task': return `Delete “${command.taskReference}”. This cannot be undone.`
    case 'search_tasks': return `Find tasks matching “${command.taskReference}”.`
    default: return command.clarificationQuestion ?? 'Please edit and try again.'
  }
}

export function VoiceDialog({ data, onSaved, onClose, onSpeak, onViewDate }: Props) {
  const [stage, setStage] = useState<Stage>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [transcript, setTranscript] = useState('')
  const [command, setCommand] = useState<VoiceCommand | null>(null)
  const [error, setError] = useState('')
  const [result, setResult] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [matches, setMatches] = useState<Task[]>([])
  const recording = useRef<Recording | null>(null)
  const mounted = useRef(true)
  const busy = useRef(false)

  useEffect(() => {
    mounted.current = true
    void api.voiceProviderStatus().catch((cause: unknown) => {
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : String(cause))
        setStage('error')
      }
    })
    const onVisibility = () => {
      if (document.visibilityState !== 'visible' && recording.current) {
        recording.current.cancel()
        recording.current = null
        busy.current = false
        setStage('error')
        setError('Recording stopped because Tend was hidden. Start a new recording when you return.')
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      mounted.current = false
      recording.current?.cancel()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
  useEffect(() => {
    if (stage !== 'recording') return
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [stage])

  const interpret = (text: string) => {
    setStage('interpreting')
    const parsed = parseVoiceCommand(text)
    setCommand(parsed)
    setSelectedId('')
    setMatches([])
    setStage('review')
  }

  const start = async () => {
    if (busy.current) return
    busy.current = true
    setError('')
    setStage('permission')
    setElapsed(0)
    try {
      await api.voiceProviderStatus()
      const next = await startRecording(
        (audio) => {
          recording.current = null
          if (!mounted.current) return
          setStage('transcribing')
          void api.transcribeAudio(audio, data.settings.voiceLanguage).then((text) => {
            if (!mounted.current) return
            setTranscript(text)
            interpret(text)
          }).catch((cause: unknown) => {
            if (!mounted.current) return
            setError(cause instanceof Error ? cause.message : String(cause))
            setStage('error')
          }).finally(() => { busy.current = false })
        },
        (reason) => {
          busy.current = false
          if (mounted.current) { setError(reason); setStage('error') }
        },
        () => { if (mounted.current) setError('45-second recording limit reached. Processing what you said.') },
      )
      if (!mounted.current) next.cancel()
      else { recording.current = next; setStage('recording') }
    } catch (cause) {
      busy.current = false
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : String(cause))
        setStage('error')
      }
    }
  }

  const stop = () => {
    if (!recording.current) return
    setStage('transcribing')
    recording.current.stop()
    recording.current = null
  }

  const execute = async () => {
    if (busy.current || !command || command.intent === 'unknown') return
    busy.current = true
    setStage('saving')
    setError('')
    try {
      // Always re-fetch before acting: a task may have changed in the widget meanwhile.
      const latest = await api.getAppData()
      let output = ''
      let next: AppData | null = null
      if (command.intent === 'add_task' && command.taskTitle) {
        next = await api.createTask(emptyDraft({
          title: command.taskTitle, dueDate: command.targetDate ?? null, dueTime: command.targetTime ?? null,
        }))
        output = `Added “${command.taskTitle}”${command.targetDate ? ` to ${formatDueDate(command.targetDate)} (${command.targetDate})` : ' without a due date'}.`
        if (command.targetDate) onViewDate(command.targetDate)
      } else if (command.intent === 'list_tasks' && command.targetDate) {
        const category = command.categoryReference
          ? latest.categories.find((item) => item.name.toLowerCase() === command.categoryReference?.toLowerCase())
          : undefined
        if (command.categoryReference && !category) throw new Error(`There is no ${command.categoryReference} list. Edit your transcript or create that list first.`)
        const summary = briefing(latest.tasks, command.targetDate, command.targetDatePhrase ?? command.targetDate, category?.id)
        onSpeak(summary)
        output = summary
      } else if (command.intent === 'search_tasks' && command.taskReference) {
        const found = findTasks(latest.tasks, command.taskReference)
        setMatches(found)
        output = found.length ? `Found ${found.length} matching ${found.length === 1 ? 'task' : 'tasks'}.` : 'No matching tasks found. Edit the transcript to search again.'
      } else if (command.taskReference && ['complete_task', 'move_task', 'delete_task'].includes(command.intent)) {
        const found = findTasks(latest.tasks.filter((task) => command.intent === 'complete_task' ? !task.completed : true), command.taskReference)
        if (!found.length) throw new Error('No matching task was found. Edit the transcript or check the task name.')
        if (!selectedId || !found.some((task) => task.id === selectedId)) {
          setMatches(found)
          setStage('review')
          setError(found.length > 1 ? 'Several tasks match. Choose one before confirming.' : 'Select the matching task to confirm the action.')
          return
        }
        const task = found.find((item) => item.id === selectedId)!
        if (command.intent === 'delete_task') {
          next = await api.deleteTask(task.id)
          output = `Deleted “${task.title}”.`
        } else if (command.intent === 'complete_task') {
          next = await api.setTaskCompleted(task.id, true)
          output = `Completed “${task.title}”.`
        } else if (command.intent === 'move_task' && command.targetDate) {
          next = await api.updateTask(task.id, { ...draftFromTask(task), dueDate: command.targetDate, dueTime: null })
          output = `Moved “${task.title}” to ${command.targetDate}.`
          onViewDate(command.targetDate)
        }
      }
      if (!output) throw new Error('The command needs more detail. Edit the transcript and try again.')
      if (next) onSaved(next)
      setResult(output)
      setStage('success')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setStage('review')
    } finally {
      busy.current = false
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && stage !== 'saving') onClose() }}>
      <div className="dialog voice-dialog" role="dialog" aria-modal="true" aria-labelledby="voice-title">
        <header className="dialog-head">
          <div><span className="eyebrow">A calmer way to capture</span><h2 id="voice-title">Voice assistant</h2></div>
          <button type="button" className="icon-button" aria-label="Close voice assistant" onClick={onClose}><X size={17} /></button>
        </header>
        <div className="dialog-body voice-body">
          <p className="voice-hint">Speak a short command, like “Add buy milk to today” or “What do I need to do today?” Audio is not saved.</p>
          {stage === 'idle' || stage === 'error' || stage === 'success' || stage === 'review' ? (
            <button type="button" className="button-primary" onClick={() => void start()}><Mic size={16} /> Speak a task</button>
          ) : null}
          {stage === 'permission' ? <p role="status"><LoaderCircle size={16} className="spin" /> Waiting for microphone permission…</p> : null}
          {stage === 'recording' ? <div className="voice-recording" role="status"><span className="voice-record-dot" /> Recording · {elapsed}s / 45s <button type="button" className="button-secondary" onClick={stop}><Square size={13} /> Stop</button></div> : null}
          {stage === 'transcribing' || stage === 'interpreting' || stage === 'saving' ? <p role="status"><LoaderCircle size={16} className="spin" /> {stage === 'transcribing' ? 'Transcribing…' : stage === 'interpreting' ? 'Understanding your command…' : 'Working on your task…'}</p> : null}
          {error ? <p className="inline-error" role="alert">{error}</p> : null}
          {stage === 'success' ? <p className="voice-result" role="status"><Check size={16} /> {result}</p> : null}
          {(stage === 'review' || stage === 'success') && transcript ? (
            <label className="field"><span className="field-label">Transcript · edit if needed</span>
              <textarea className="task-notes-input" value={transcript} maxLength={500}
                onChange={(event) => { setTranscript(event.target.value); setCommand(null); setMatches([]); setStage('review') }}
                aria-label="Recognized transcript" rows={3} />
            </label>
          ) : null}
          {stage === 'review' && transcript && !command ? <button type="button" className="button-secondary" onClick={() => interpret(transcript)}>Understand edited text</button> : null}
          {stage === 'review' && command ? (
            <div className="voice-preview">
              <span className="field-label">What I understood</span>
              <p>{description(command)}</p>
              {command.intent === 'unknown' ? <p className="voice-hint">Edit the transcript or record again. Nothing has been changed.</p> : null}
              {matches.length ? <fieldset className="voice-matches"><legend>Choose the task</legend>{matches.map((task) => (
                <label key={task.id}><input type="radio" name="voice-match" checked={selectedId === task.id} onChange={() => { setSelectedId(task.id); setError('') }} /> {task.title} · {task.dueDate ?? 'No date'}</label>
              ))}</fieldset> : null}
              {command.intent !== 'unknown' ? <button type="button" className={command.intent === 'delete_task' ? 'button-secondary' : 'button-primary'} onClick={() => void execute()}>
                {command.intent === 'delete_task' ? 'Confirm deletion' : 'Confirm command'}
              </button> : null}
            </div>
          ) : null}
          {stage === 'success' && matches.length ? <div className="voice-matches">{matches.map((task) => <p key={task.id}>{task.title} · {task.dueDate ?? 'No date'}</p>)}</div> : null}
        </div>
      </div>
    </div>
  )
}
