import type { Priority } from './types'

const dayMs = 86_400_000

export function startOfDay(date: Date): Date {
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  return next
}

export function toDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function fromDateKey(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function todayKey(): string {
  return toDateKey(new Date())
}

export function yesterdayKey(): string {
  return addDaysToKey(todayKey(), -1)
}

export function isValidDateKey(key: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && toDateKey(fromDateKey(key)) === key
}

export function addDaysToKey(key: string, days: number): string {
  const date = fromDateKey(key)
  date.setDate(date.getDate() + days)
  return toDateKey(date)
}

export function isOverdue(key: string | null): boolean {
  return key !== null && key < todayKey()
}

export function isToday(key: string | null): boolean {
  return key === todayKey()
}

export function isUpcoming(key: string | null): boolean {
  return key !== null && key > todayKey()
}

export function daysUntil(key: string): number {
  return Math.round((fromDateKey(key).getTime() - startOfDay(new Date()).getTime()) / dayMs)
}

export function formatDueDate(key: string | null): string {
  if (!key) return 'No date'
  const days = daysUntil(key)
  if (days < 0) {
    const amount = Math.abs(days)
    return amount === 1 ? 'Yesterday' : `${amount} days overdue`
  }
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  const date = fromDateKey(key)
  if (days < 7) {
    return new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date)
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date)
}

export function formatLongDate(date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(date)
}

export function formatUppercaseDate(date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
    .format(date)
    .toUpperCase()
}

export function formatCompletedDate(value: string | null): string {
  if (!value) return 'Completed'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Completed'
  return `Done ${new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date)}`
}

export const priorityLabels: Record<Priority, string> = {
  none: 'No priority',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}

export const priorityColors: Record<Priority, string> = {
  none: '#7c857e',
  low: '#6fc7a4',
  medium: '#eec36c',
  high: '#ff7b6b',
}

export function greetingForNow(date = new Date()): string {
  const hour = date.getHours()
  if (hour < 5) return 'Still up'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}
