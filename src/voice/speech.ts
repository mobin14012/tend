import { sortOpenTasks } from '../lib/tasks'
import type { Task } from '../lib/types'

export function tasksOnDate(tasks: Task[], date: string, categoryId?: string): Task[] {
  return sortOpenTasks(tasks.filter((task) =>
    !task.completed && task.dueDate === date && (!categoryId || task.categoryId === categoryId),
  ))
}

export function briefing(tasks: Task[], date: string, label: string, categoryId?: string): string {
  const pending = tasksOnDate(tasks, date, categoryId)
  if (!pending.length) return `You have no pending tasks for ${label}.`
  const intro = `You have ${pending.length} pending ${pending.length === 1 ? 'task' : 'tasks'} for ${label}.`
  const items = pending.slice(0, 10).map((task, index) => {
    const time = task.dueTime ? ` at ${new Date(2026, 0, 1, Number(task.dueTime.slice(0, 2)), Number(task.dueTime.slice(3))).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ''
    return `${index + 1}: ${task.title}${time}.`
  }).join(' ')
  return `${intro} ${items}${pending.length > 10 ? ` And ${pending.length - 10} more.` : ''}`
}

export function findTasks(tasks: Task[], reference: string): Task[] {
  const query = reference.toLocaleLowerCase()
    .replace(/^(?:my|the|a)\s+/, '').replace(/\s+task$/, '').trim()
  if (!query || query.length < 2) return []
  const exact = tasks.filter((task) => task.title.toLocaleLowerCase() === query)
  if (exact.length) return exact
  return tasks.filter((task) => task.title.toLocaleLowerCase().includes(query))
}
