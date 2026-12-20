export type Priority = 'none' | 'low' | 'medium' | 'high'
export type Theme = 'system' | 'light' | 'dark'

export interface Task {
  id: string
  title: string
  notes: string
  completed: boolean
  categoryId: string | null
  priority: Priority
  dueDate: string | null
  dueTime: string | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export interface Category {
  id: string
  name: string
  color: string
  createdAt: string
}

export interface Note {
  id: string
  title: string
  body: string
  createdAt: string
  updatedAt: string
}

export interface Settings {
  widgetEnabled: boolean
  theme: Theme
  launchAtStartup: boolean
  widgetX: number | null
  widgetY: number | null
  voiceLanguage: 'auto' | 'en' | 'bn'
  voiceName: string
  speechRate: number
  speechVolume: number
  dailyBriefing: boolean
  briefingOnOpen: boolean
  briefingTime: string
}

export interface AppData {
  tasks: Task[]
  categories: Category[]
  settings: Settings
}

export interface TaskDraft {
  title: string
  notes: string
  categoryId: string | null
  priority: Priority
  dueDate: string | null
  dueTime?: string | null
}

export interface SettingsPatch {
  widgetEnabled?: boolean
  theme?: Theme
  launchAtStartup?: boolean
  voiceLanguage?: 'auto' | 'en' | 'bn'
  voiceName?: string
  speechRate?: number
  speechVolume?: number
  dailyBriefing?: boolean
  briefingOnOpen?: boolean
  briefingTime?: string
}
