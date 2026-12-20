import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type {
  AppData,
  Category,
  Note,
  Priority,
  SettingsPatch,
  Task,
  TaskDraft,
} from './types'

export interface VoiceProviderStatus {
  configured: boolean
  source: 'environment' | 'saved' | 'codex' | null
  url: string | null
  model: string | null
  hasKey: boolean
  error: string | null
  account: string | null
}

export const api = {
  getAppData: () => invoke<AppData>('get_app_data'),
  listNotes: () => invoke<Note[]>('list_notes'),
  saveNote: (previous: Note | null, title: string, body: string) =>
    invoke<Note>('save_note', { previous, title, body }),
  deleteNote: (previous: Note) => invoke<void>('delete_note', { previous }),
  transcribeAudio: (audio: Uint8Array, language: 'auto' | 'en' | 'bn') =>
    invoke<string>('transcribe_audio', { audio: Array.from(audio), language: language === 'auto' ? null : language, prompt: null }),
  voiceProviderStatus: () => invoke<VoiceProviderStatus>('voice_provider_status'),
  saveVoiceProvider: (url: string, model: string, apiKey: string | null, removeKey = false) =>
    invoke<VoiceProviderStatus>('save_voice_provider', { url, model, apiKey, removeKey }),
  removeVoiceProvider: () => invoke<VoiceProviderStatus>('remove_voice_provider'),
  selectCodexVoice: () => invoke<VoiceProviderStatus>('select_codex_voice'),
  startCodexLogin: () => invoke<void>('start_codex_login'),

  createTask: (draft: TaskDraft) => invoke<AppData>('create_task', { draft }),

  updateTask: (id: string, draft: TaskDraft) =>
    invoke<AppData>('update_task', { id, draft }),

  setTaskCompleted: (id: string, completed: boolean) =>
    invoke<AppData>('set_task_completed', { id, completed }),

  deleteTask: (id: string) => invoke<AppData>('delete_task', { id }),

  createCategory: (name: string, color: string) =>
    invoke<AppData>('create_category', { name, color }),

  updateCategory: (id: string, name: string, color: string) =>
    invoke<AppData>('update_category', { id, name, color }),

  deleteCategory: (id: string) =>
    invoke<AppData>('delete_category', { id }),

  updateSettings: (patch: SettingsPatch) =>
    invoke<AppData>('update_settings', { patch }),

  expandWidget: () => invoke<void>('expand_widget'),
  collapseWidget: () => invoke<void>('collapse_widget'),
  saveWidgetPosition: (x: number, y: number) =>
    invoke<void>('save_widget_position', { x, y }),
  openMain: () => invoke<void>('open_main'),
  hideMain: () => invoke<void>('hide_main'),
  quitApp: () => invoke<void>('quit_app'),
}

export interface NewTaskOptions {
  title: string
  priority?: Priority
  categoryId?: string | null
  dueDate?: string | null
  dueTime?: string | null
  notes?: string
}

export function emptyDraft(options: NewTaskOptions): TaskDraft {
  return {
    title: options.title,
    notes: options.notes ?? '',
    categoryId: options.categoryId ?? null,
    priority: options.priority ?? 'none',
    dueDate: options.dueDate ?? null,
    dueTime: options.dueTime ?? null,
  }
}

export function draftFromTask(task: Task): TaskDraft {
  return {
    title: task.title,
    notes: task.notes,
    categoryId: task.categoryId,
    priority: task.priority,
    dueDate: task.dueDate,
    dueTime: task.dueTime,
  }
}

export function listenForData(
  listener: (data: AppData) => void,
): Promise<UnlistenFn> {
  return listen<AppData>('data:changed', (event) => listener(event.payload))
}

export function listenForWidgetReset(listener: () => void): Promise<UnlistenFn> {
  return listen('widget:reset', listener)
}

export function listenForCollapseRequest(
  listener: () => void,
): Promise<UnlistenFn> {
  return listen('widget:request-collapse', listener)
}

export type { Category }
