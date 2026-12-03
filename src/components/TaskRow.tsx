import { CalendarDays, Check, Flag, Pencil, StickyNote } from 'lucide-react'
import type { Category, Task } from '../lib/types'
import {
  formatCompletedDate,
  formatDueDate,
  isOverdue,
  priorityColors,
  priorityLabels,
} from '../lib/dates'

interface TaskRowProps {
  task: Task
  category?: Category
  leaving?: boolean
  onToggle: (task: Task) => void
  onEdit: (task: Task) => void
}

export function TaskRow({
  task,
  category,
  leaving = false,
  onToggle,
  onEdit,
}: TaskRowProps) {
  const overdue = !task.completed && isOverdue(task.dueDate)

  return (
    <article
      className={`task-row ${task.completed ? 'is-completed' : ''} ${leaving ? 'is-leaving' : ''}`}
    >
      <button
        type="button"
        className={`task-check ${task.completed || leaving ? 'is-checked' : ''}`}
        onClick={() => onToggle(task)}
        aria-label={
          task.completed
            ? `Mark ${task.title} incomplete`
            : `Complete ${task.title}`
        }
        aria-pressed={task.completed}
      >
        <span className="task-check-ring" aria-hidden="true">
          <Check size={12} strokeWidth={2.6} />
        </span>
      </button>

      <button
        type="button"
        className="task-main"
        onClick={() => onEdit(task)}
        aria-label={`Edit ${task.title}`}
      >
        <span className="task-title-line">
          <span className="task-title">{task.title}</span>
          {task.notes ? (
            <span className="task-note-mark" title="Has notes">
              <StickyNote size={12} />
            </span>
          ) : null}
        </span>
        <span className="task-meta">
          {category ? (
            <span className="meta-chip meta-category">
              <span
                className="category-dot category-dot-small"
                style={{ backgroundColor: category.color }}
              />
              {category.name}
            </span>
          ) : (
            <span className="meta-chip meta-muted">No list</span>
          )}

          {task.priority !== 'none' ? (
            <span
              className={`meta-chip meta-priority priority-${task.priority}`}
              title={`${priorityLabels[task.priority]} priority`}
            >
              <Flag size={11} fill={priorityColors[task.priority]} />
              {priorityLabels[task.priority]}
            </span>
          ) : null}

          {task.dueDate ? (
            <span className={`meta-chip meta-date ${overdue ? 'is-overdue' : ''}`}>
              <CalendarDays size={11} />
              {formatDueDate(task.dueDate)}{task.dueTime ? ` · ${task.dueTime}` : ''}
            </span>
          ) : null}

          {task.completed ? (
            <span className="meta-chip meta-muted">
              {formatCompletedDate(task.completedAt)}
            </span>
          ) : null}
        </span>
      </button>

      <button
        type="button"
        className="task-edit-button"
        aria-label={`Edit ${task.title}`}
        title="Edit task"
        onClick={() => onEdit(task)}
      >
        <Pencil size={14} />
      </button>
    </article>
  )
}
