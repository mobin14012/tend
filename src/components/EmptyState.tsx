import { Plus } from 'lucide-react'
import { ProgressRing } from './ProgressRing'

interface EmptyStateProps {
  kind: 'today' | 'yesterday' | 'upcoming' | 'all' | 'completed' | 'category'
  onAdd?: () => void
}

const copy: Record<
  EmptyStateProps['kind'],
  { title: string; body: string; action: string | null; progress: number }
> = {
  today: {
    title: 'Today is clear.',
    body: 'Nothing calling for you right now. Leave some room, or add one small thing.',
    action: 'Add for today',
    progress: 0,
  },
  yesterday: {
    title: 'Yesterday is clear.',
    body: 'Nothing remains from yesterday. You can still add a task to that date.',
    action: 'Add for yesterday',
    progress: 0,
  },
  upcoming: {
    title: 'Nothing ahead yet.',
    body: 'Dated tasks will gather here so the week never surprises you.',
    action: 'Add an upcoming task',
    progress: 0,
  },
  all: {
    title: 'A clean slate.',
    body: 'Give a task a home and it will stay close — in this window and on your desktop.',
    action: 'Add your first task',
    progress: 0,
  },
  completed: {
    title: 'Nothing finished yet.',
    body: 'Completed tasks will settle here. They are never deleted unless you choose.',
    action: null,
    progress: 1,
  },
  category: {
    title: 'This list is quiet.',
    body: 'Add a task to this list and it will keep you company on your desktop.',
    action: 'Add a task',
    progress: 0,
  },
}

export function EmptyState({ kind, onAdd }: EmptyStateProps) {
  const content = copy[kind]
  return (
    <div className="empty-state">
      <div className="empty-orbit" aria-hidden="true">
        <ProgressRing progress={content.progress} size={92} stroke={1}>
          <span className="empty-orbit-core">
            <Plus size={18} strokeWidth={1.6} />
          </span>
        </ProgressRing>
        <span className="empty-satellite" />
      </div>
      <h2>{content.title}</h2>
      <p>{content.body}</p>
      {content.action && onAdd ? (
        <button type="button" className="text-button" onClick={onAdd}>
          <Plus size={14} />
          {content.action}
        </button>
      ) : null}
    </div>
  )
}
