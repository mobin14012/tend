import type { Task } from './types'
import { isOverdue, isToday, isUpcoming, todayKey, yesterdayKey } from './dates'

export type ViewId =
  | 'today'
  | 'yesterday'
  | 'upcoming'
  | 'all'
  | 'completed'
  | `category:${string}`

const priorityRank = { high: 0, medium: 1, low: 2, none: 3 }

export function sortOpenTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate)
    }
    if (a.dueDate && !b.dueDate) return -1
    if (!a.dueDate && b.dueDate) return 1
    const priority = priorityRank[a.priority] - priorityRank[b.priority]
    if (priority !== 0) return priority
    return b.createdAt.localeCompare(a.createdAt)
  })
}

export function sortCompletedTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) =>
    (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt),
  )
}

export function tasksForView(tasks: Task[], view: ViewId): Task[] {
  const open = tasks.filter((task) => !task.completed)
  const completed = tasks.filter((task) => task.completed)

  if (view === 'completed') return sortCompletedTasks(completed)
  if (view === 'today') {
    return sortOpenTasks(open.filter((task) => isToday(task.dueDate) || (isOverdue(task.dueDate) && task.dueDate !== yesterdayKey())))
  }
  if (view === 'yesterday') return sortOpenTasks(open.filter((task) => task.dueDate === yesterdayKey()))
  if (view === 'upcoming') {
    return sortOpenTasks(open.filter((task) => isUpcoming(task.dueDate)))
  }
  if (view === 'all') return sortOpenTasks(open)
  if (view.startsWith('category:')) {
    const categoryId = view.slice('category:'.length)
    return sortOpenTasks(open.filter((task) => task.categoryId === categoryId))
  }
  return sortOpenTasks(open)
}

export function openTaskCounts(tasks: Task[], categoryId?: string): number {
  return tasks.filter(
    (task) =>
      !task.completed && (categoryId === undefined || task.categoryId === categoryId),
  ).length
}

export function todayProgress(tasks: Task[]): { done: number; total: number } {
  const today = todayKey()
  const dueToday = tasks.filter((task) => task.dueDate === today)
  return {
    done: dueToday.filter((task) => task.completed).length,
    total: dueToday.length,
  }
}

export function allDoneCount(tasks: Task[]): { done: number; total: number } {
  return {
    done: tasks.filter((task) => task.completed).length,
    total: tasks.length,
  }
}
