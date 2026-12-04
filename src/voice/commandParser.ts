import { addDaysToKey, isValidDateKey, toDateKey } from '../lib/dates.ts'

export type VoiceIntent =
  | 'add_task' | 'list_tasks' | 'complete_task' | 'move_task'
  | 'delete_task' | 'search_tasks' | 'unknown'

export interface VoiceCommand {
  intent: VoiceIntent
  taskTitle?: string
  targetDate?: string
  targetDatePhrase?: 'today' | 'yesterday' | 'tomorrow' | 'specific_date'
  targetTime?: string
  taskReference?: string
  categoryReference?: string
  confidence: number
  requiresConfirmation: boolean
  clarificationQuestion?: string
}

const uncertain = (question: string): VoiceCommand => ({
  intent: 'unknown', confidence: 0, requiresConfirmation: true, clarificationQuestion: question,
})

function resolveDate(text: string, now: Date): Pick<VoiceCommand, 'targetDate' | 'targetDatePhrase'> | null {
  const key = toDateKey(now)
  if (/\byesterday(?:'s)?\b|গতকাল/i.test(text)) return { targetDate: addDaysToKey(key, -1), targetDatePhrase: 'yesterday' }
  if (/\btomorrow\b|আগামীকাল/i.test(text)) return { targetDate: addDaysToKey(key, 1), targetDatePhrase: 'tomorrow' }
  if (/\btoday(?:'s)?\b|আজকে|আজ\b/i.test(text)) return { targetDate: key, targetDatePhrase: 'today' }
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/)
  if (iso) return isValidDateKey(iso[1]) ? { targetDate: iso[1], targetDatePhrase: 'specific_date' } : null
  const named = text.match(/\b(?:on\s+)?(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i)
  if (named) {
    const month = ['january','february','march','april','may','june','july','august','september','october','november','december'].indexOf(named[1].toLowerCase()) + 1
    const year = named[3] ? Number(named[3]) : now.getFullYear()
    const date = `${year}-${String(month).padStart(2, '0')}-${String(Number(named[2])).padStart(2, '0')}`
    return isValidDateKey(date) ? { targetDate: date, targetDatePhrase: 'specific_date' } : null
  }
  return null
}

function cleanTitle(value: string): string {
  return value.trim().replace(/\s+/g, ' ').replace(/^[,:-]+|[.!?,:;\s]+$/g, '')
}

function extractDateAndTime(text: string, now: Date) {
  const date = resolveDate(text, now)
  const timeMatch = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i)
  let targetTime: string | undefined
  if (timeMatch) {
    const hour = Number(timeMatch[1])
    const minute = Number(timeMatch[2] ?? 0)
    if (hour < 1 || hour > 12 || minute > 59) return { date, invalidTime: true, targetTime }
    targetTime = `${String(hour % 12 + (/^p/i.test(timeMatch[3]) ? 12 : 0)).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  }
  return { date, invalidTime: false, targetTime }
}

export function parseVoiceCommand(transcript: string, now = new Date()): VoiceCommand {
  const text = transcript.trim().replace(/[.!?]+$/, '')
  if (!text || text.length > 500) return uncertain('Please say a short task command, or edit the transcript.')
  const { date, invalidTime, targetTime } = extractDateAndTime(text, now)
  if (invalidTime) return uncertain('What time did you mean? Please edit the transcript.')
  const banglaDate = /আজকে|আজ|গতকাল|আগামীকাল/g
  if (/(?:যোগ করো|যোগ করুন|মনে করিয়ে দাও)$/.test(text)) {
    const title = cleanTitle(text.replace(banglaDate, '').replace(/(?:যোগ করো|যোগ করুন|মনে করিয়ে দাও)$/, ''))
    if (!date || !title) return uncertain('Please say the task and whether it is for today, yesterday, or tomorrow.')
    return { intent: 'add_task', taskTitle: title, ...date, confidence: 0.9, requiresConfirmation: true }
  }
  if (date && /কি কি কাজ আছে|কী কী কাজ আছে|কাজগুলো বলো|কাজগুলি বলো/.test(text)) {
    return { intent: 'list_tasks', ...date, confidence: 0.9, requiresConfirmation: false }
  }
  const calendarWords = /\b(today(?:'s)?|yesterday(?:'s)?|tomorrow|on\s+\d{4}-\d{2}-\d{2}|\d{4}-\d{2}-\d{2}|(?:on\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)\b/gi
  const dateMentioned = /\b(today|yesterday|tomorrow|\d{4}-\d{2}-\d{2}|january|february|march|april|may|june|july|august|september|october|november|december|next\s+\w+)\b|আজকে|আজ|গতকাল|আগামীকাল/i.test(text)
  if (dateMentioned && !date) return uncertain('Which exact date did you mean? Try today, yesterday, tomorrow, or YYYY-MM-DD.')
  if (/^what (?:tasks|work) (?:are|is) scheduled (?:for|on)\b/i.test(text)) {
    if (!date) return uncertain('Which day should I read?')
    return { intent: 'list_tasks', ...date, confidence: 0.96, requiresConfirmation: false }
  }
  const list = text.match(/^(?:what (?:work |tasks? )?(?:do i (?:need to do|have)|did i have|is (?:on|for))|(?:read|list|tell me|show me) (?:my )?(?:tasks?|list))(?:\s+(?:for|on|to do))?\s*(.*)$/i)
  if (list) {
    if (!date) return uncertain('Which day should I read?')
    const categoryReference = /\bwork\b/i.test(text) ? 'Work' : undefined
    return { intent: 'list_tasks', ...date, categoryReference, confidence: 0.96, requiresConfirmation: false }
  }
  const completion = text.match(/^(?:mark|complete|finish|check off)\s+(.+)$/i)
  if (completion) {
    const taskReference = cleanTitle(completion[1].replace(/\s+as\s+(?:completed|done|finished)$/i, ''))
    if (!taskReference || /^(this|that|it|the task)$/i.test(taskReference)) return uncertain('Which task should I complete?')
    return { intent: 'complete_task', taskReference, confidence: 0.9, requiresConfirmation: true }
  }
  const move = text.match(/^move\s+(.+?)\s+to\s+(.+)$/i)
  if (move) {
    if (!date) return uncertain('What date should I move the task to?')
    return { intent: 'move_task', taskReference: cleanTitle(move[1]), ...date, confidence: 0.9, requiresConfirmation: true }
  }
  const deletion = text.match(/^(?:delete|remove)\s+(.+)$/i)
  if (deletion) return { intent: 'delete_task', taskReference: cleanTitle(deletion[1]), confidence: 0.9, requiresConfirmation: true }
  const search = text.match(/^(?:find|search for|look for)\s+(.+)$/i)
  if (search) return { intent: 'search_tasks', taskReference: cleanTitle(search[1]), confidence: 0.9, requiresConfirmation: false }
  // Dictation often produces a request rather than an explicit "add" command.
  // Require a clear action verb so "I need help today" is not mistaken for a task.
  const need = text.match(/^i\s+(?:need|have|want)\s+(?:to\s+)?(?=(?:buy|get|pick up|purchase|call|email|send|submit|finish|complete|do|make|prepare|pay|book|schedule|clean|wash|visit|meet|take|bring|return|write|read|study|work on)\b)(.+)$/i)
  const add = text.match(/^(?:add|create|remind me to)\s+(.+)$/i) ?? need
  if (!add) return uncertain('I could not understand that command. Try “Add buy milk to today”.')
  const withoutTime = add[1].replace(/\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?$/i, '')
  const trailingDate = new RegExp(`(?:\\s+(?:to|for|on)\\s+)?${calendarWords.source}(?:\\s+list)?\\s*$`, 'i')
  const title = cleanTitle(withoutTime.replace(trailingDate, '').replace(/\s+(?:আজকে|আজ|গতকাল|আগামীকাল)\s*$/, ''))
  if (!title || /^(this|that|it|something|a task|the task)$/i.test(title)
    || (need && /^(?:buy|get|pick up|purchase|call|email|send|submit|finish|complete|do|make|prepare|pay|book|schedule|clean|wash|visit|meet|take|bring|return|write|read|study|work on)(?:\s+(?:this|that|it|something|a task|the task))?$/i.test(title))) {
    return uncertain(date?.targetDatePhrase === 'today' ? "What task should I add to today's list?" : 'What task should I add?')
  }
  if (title.length > 240) return uncertain('Please shorten the task title to 240 characters.')
  if (targetTime && !date) return uncertain('Which day should I schedule that time?')
  return {
    intent: 'add_task', taskTitle: title, ...date, targetTime,
    confidence: date ? 0.98 : 0.75, requiresConfirmation: !date,
    clarificationQuestion: date ? undefined : 'No date was mentioned. Add this task without a due date?',
  }
}
