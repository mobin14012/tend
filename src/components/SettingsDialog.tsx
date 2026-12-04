import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  Laptop,
  LoaderCircle,
  LogOut,
  Monitor,
  Moon,
  Volume2,
  Plus,
  Sun,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../lib/api'
import type { AppData, SettingsPatch, Theme } from '../lib/types'
import { Toggle } from './Toggle'

interface SettingsDialogProps {
  data: AppData
  focusLists?: boolean
  onClose: () => void
  onSaved: (data: AppData) => void
  onOpenVoice: () => void
}

const palette = ['#5EE6A8', '#7EB6FF', '#F3BF75', '#CBA6FF', '#FF9C8A', '#78D9D1']

const themes: { id: Theme; label: string; icon: ReactNode; hint: string }[] = [
  { id: 'system', label: 'System', icon: <Laptop size={17} />, hint: 'Follows Windows' },
  { id: 'light', label: 'Light', icon: <Sun size={17} />, hint: 'Paper & daylight' },
  { id: 'dark', label: 'Dark', icon: <Moon size={17} />, hint: 'Quiet & focused' },
]

export function SettingsDialog({
  data,
  focusLists = false,
  onClose,
  onSaved,
  onOpenVoice,
}: SettingsDialogProps) {
  const [busySetting, setBusySetting] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [newListOpen, setNewListOpen] = useState(focusLists)
  const [newListName, setNewListName] = useState('')
  const [newListColor, setNewListColor] = useState(palette[0])
  const [listBusy, setListBusy] = useState(false)
  const [deleteListId, setDeleteListId] = useState<string | null>(null)
  const [confirmQuit, setConfirmQuit] = useState(false)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const listInputRef = useRef<HTMLInputElement>(null)
  const listsRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!('speechSynthesis' in window)) return
    const refresh = () => setVoices(window.speechSynthesis.getVoices())
    refresh()
    window.speechSynthesis.addEventListener('voiceschanged', refresh)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', refresh)
  }, [])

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

  useEffect(() => {
    if (!focusLists) return
    const timer = window.setTimeout(() => {
      listsRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      listInputRef.current?.focus()
    }, 120)
    return () => window.clearTimeout(timer)
  }, [focusLists])

  const updateSetting = async (key: string, patch: SettingsPatch) => {
    setBusySetting(key)
    setError('')
    try {
      const next = await api.updateSettings(patch)
      onSaved(next)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusySetting(null)
    }
  }

  const addList = async () => {
    const name = newListName.trim()
    if (!name) {
      setError('Give the list a name.')
      listInputRef.current?.focus()
      return
    }
    setListBusy(true)
    setError('')
    try {
      const next = await api.createCategory(name, newListColor)
      onSaved(next)
      setNewListName('')
      setNewListOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setListBusy(false)
    }
  }

  const removeList = async (id: string) => {
    setListBusy(true)
    setError('')
    try {
      const next = await api.deleteCategory(id)
      onSaved(next)
      setDeleteListId(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setListBusy(false)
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
        className="dialog settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <header className="dialog-head settings-head">
          <div>
            <span className="eyebrow">Make Tend yours</span>
            <h2 id="settings-title">Settings</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </header>

        <div className="settings-body">
          <section className="settings-section">
            <div className="settings-section-copy">
              <h3>Appearance</h3>
              <p>One mood for both windows. System follows your Windows theme.</p>
            </div>
            <div className="theme-options">
              {themes.map((theme) => (
                <button
                  type="button"
                  key={theme.id}
                  className={`theme-option ${data.settings.theme === theme.id ? 'is-active' : ''}`}
                  onClick={() => void updateSetting(`theme-${theme.id}`, { theme: theme.id })}
                  disabled={busySetting !== null}
                >
                  <span className={`theme-swatch theme-swatch-${theme.id}`}>
                    <span className="theme-swatch-glow" />
                    <span className="theme-swatch-card" />
                  </span>
                  <span className="theme-option-label">
                    {theme.icon}
                    {theme.label}
                    {data.settings.theme === theme.id ? (
                      <Check size={13} className="theme-check" />
                    ) : null}
                  </span>
                  <span className="theme-option-hint">{theme.hint}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-copy">
              <h3>Desktop</h3>
              <p>Tend can stay out of the way while keeping your tasks one click away.</p>
            </div>
            <div className="setting-rows">
              <div className="setting-row">
                <div className="setting-row-copy">
                  <span>Floating widget</span>
                  <small>Show the always-on-top orb on your desktop.</small>
                </div>
                <Toggle
                  checked={data.settings.widgetEnabled}
                  onChange={(enabled) =>
                    void updateSetting('widget', { widgetEnabled: enabled })
                  }
                  label="Enable floating widget"
                  disabled={busySetting !== null}
                />
              </div>
              <div className="setting-row">
                <div className="setting-row-copy">
                  <span>Launch at Windows startup</span>
                  <small>Start quietly in the tray when you sign in.</small>
                </div>
                <Toggle
                  checked={data.settings.launchAtStartup}
                  onChange={(enabled) =>
                    void updateSetting('startup', { launchAtStartup: enabled })
                  }
                  label="Launch at Windows startup"
                  disabled={busySetting !== null}
                />
              </div>
              <div className="setting-row setting-row-note">
                <span className="setting-row-icon">
                  <Monitor size={15} />
                </span>
                <div className="setting-row-copy">
                  <span>Always in the tray</span>
                  <small>Closing this window leaves Tend running in your system tray.</small>
                </div>
              </div>
            </div>
          </section>

          <section className="settings-section" ref={listsRef}>
            <div className="settings-section-copy">
              <h3>Lists</h3>
              <p>Simple buckets for your tasks. Removing a list never removes its tasks.</p>
            </div>
            <div className="list-manager">
              {data.categories.map((category) => (
                <div className="list-manager-row" key={category.id}>
                  <span className="list-color-preview" style={{ background: category.color }} />
                  <span className="list-manager-name">{category.name}</span>
                  <span className="list-manager-count">
                    {data.tasks.filter((task) => !task.completed && task.categoryId === category.id).length}{' '}
                    open
                  </span>
                  {deleteListId === category.id ? (
                    <div className="list-delete-confirm">
                      <span>Remove list? Tasks stay safe.</span>
                      <button
                        type="button"
                        className="danger-text"
                        disabled={listBusy}
                        onClick={() => void removeList(category.id)}
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        className="quiet-text"
                        onClick={() => setDeleteListId(null)}
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="icon-button icon-button-quiet list-delete-button"
                      aria-label={`Remove ${category.name} list`}
                      title="Remove list"
                      onClick={() => setDeleteListId(category.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}

              {newListOpen ? (
                <form
                  className="new-list-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void addList()
                  }}
                >
                  <input
                    ref={listInputRef}
                    value={newListName}
                    onChange={(event) => {
                      setNewListName(event.target.value)
                      if (error) setError('')
                    }}
                    placeholder="List name"
                    maxLength={40}
                    aria-label="New list name"
                  />
                  <div className="color-picker" aria-label="List color">
                    {palette.map((color) => (
                      <button
                        type="button"
                        key={color}
                        className={`color-swatch ${newListColor === color ? 'is-active' : ''}`}
                        style={{ background: color }}
                        aria-label={`Use ${color}`}
                        onClick={() => setNewListColor(color)}
                      />
                    ))}
                  </div>
                  <div className="new-list-actions">
                    <button
                      type="button"
                      className="quiet-text"
                      onClick={() => {
                        setNewListOpen(false)
                        setNewListName('')
                      }}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="button-primary button-compact" disabled={listBusy}>
                      {listBusy ? <LoaderCircle size={14} className="spin" /> : <Plus size={14} />}
                      Add list
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="add-list-button"
                  onClick={() => {
                    setNewListOpen(true)
                    window.setTimeout(() => listInputRef.current?.focus(), 30)
                  }}
                >
                  <Plus size={14} />
                  New list
                </button>
              )}
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-copy">
              <h3><Volume2 size={16} /> Voice &amp; sound</h3>
              <p>Commands use your microphone and your configured speech provider. Recordings are never saved.</p>
            </div>
            <div className="setting-rows voice-settings">
              <div className="setting-row">
                <span className="setting-row-copy"><span>Speech recognition provider</span><small>Add an endpoint, model, and optional API key inside Tend.</small></span>
                <button type="button" className="button-secondary" onClick={onOpenVoice}>Set up voice</button>
              </div>
              <label className="setting-row"><span className="setting-row-copy"><span>Recognition language</span><small>Auto Detect supports mixed speech when your provider does.</small></span>
                <select className="field-control" value={data.settings.voiceLanguage} disabled={busySetting !== null}
                  onChange={(event) => void updateSetting('language', { voiceLanguage: event.target.value as 'auto' | 'en' | 'bn' })}>
                  <option value="auto">Auto Detect</option><option value="en">English</option><option value="bn">Bangla</option>
                </select>
              </label>
              <label className="setting-row"><span className="setting-row-copy"><span>Playback voice</span><small>Installed Windows voices; unavailable voices fall back to default.</small></span>
                <select className="field-control" value={data.settings.voiceName} disabled={busySetting !== null}
                  onChange={(event) => void updateSetting('voice', { voiceName: event.target.value })}>
                  <option value="">System default</option>
                  {voices.map((voice) => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} · {voice.lang}</option>)}
                </select>
              </label>
              <label className="setting-row"><span className="setting-row-copy"><span>Speech rate</span><small>{data.settings.speechRate.toFixed(1)}×</small></span>
                <input type="range" min="0.6" max="1.5" step="0.1" value={data.settings.speechRate} disabled={busySetting !== null}
                  onChange={(event) => void updateSetting('rate', { speechRate: Number(event.target.value) })} />
              </label>
              <label className="setting-row"><span className="setting-row-copy"><span>Volume</span><small>{Math.round(data.settings.speechVolume * 100)}%</small></span>
                <input type="range" min="0" max="1" step="0.1" value={data.settings.speechVolume} disabled={busySetting !== null}
                  onChange={(event) => void updateSetting('volume', { speechVolume: Number(event.target.value) })} />
              </label>
              <div className="setting-row"><span className="setting-row-copy"><span>Read tasks when Tend opens</span><small>Once per day, when the main window first becomes active. Never during quiet tray startup. Takes effect next launch.</small></span>
                <Toggle checked={data.settings.briefingOnOpen} label="Read today's tasks when Tend opens" disabled={busySetting !== null}
                  onChange={(briefingOnOpen) => void updateSetting('briefing-on-open', { briefingOnOpen })} />
              </div>
              <div className="setting-row"><span className="setting-row-copy"><span>Daily spoken briefing</span><small>Opt in to speak once a day while the main window is open and active.</small></span>
                <Toggle checked={data.settings.dailyBriefing} label="Enable daily spoken briefing" disabled={busySetting !== null}
                  onChange={(dailyBriefing) => void updateSetting('briefing', { dailyBriefing })} />
              </div>
              {data.settings.dailyBriefing ? <label className="setting-row"><span className="setting-row-copy"><span>Briefing time</span><small>Your local time. Tend must be open and active.</small></span>
                <input type="time" className="field-control" value={data.settings.briefingTime} disabled={busySetting !== null}
                  onChange={(event) => void updateSetting('briefing-time', { briefingTime: event.target.value })} />
              </label> : null}
            </div>
          </section>

          <section className="settings-section settings-about">
            <div className="settings-section-copy">
              <h3>Your data</h3>
              <p>Tasks live in a local SQLite database on this PC. No account, no cloud.</p>
            </div>
            <div className="settings-about-actions">
              {confirmQuit ? (
                <div className="quit-confirm">
                  <span>Quit Tend entirely? Your tasks stay saved.</span>
                  <button
                    type="button"
                    className="danger-text"
                    onClick={() => void api.quitApp()}
                  >
                    Quit
                  </button>
                  <button
                    type="button"
                    className="quiet-text"
                    onClick={() => setConfirmQuit(false)}
                  >
                    Stay
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="quit-button"
                  onClick={() => setConfirmQuit(true)}
                >
                  <LogOut size={14} />
                  Quit Tend
                </button>
              )}
            </div>
          </section>

          {error ? <p className="inline-error settings-error">{error}</p> : null}
        </div>
      </div>
    </div>
  )
}
