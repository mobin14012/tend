import type { ReactNode } from 'react'
import {
  CalendarDays,
  History,
  CheckCircle2,
  Layers3,
  BookOpenText,
  Plus,
  Settings2,
  Sun,
} from 'lucide-react'
import type { AppData } from '../lib/types'
import { todayKey, yesterdayKey } from '../lib/dates'
import type { ViewId } from '../lib/tasks'
import { allDoneCount, openTaskCounts, todayProgress } from '../lib/tasks'
import { ProgressRing } from './ProgressRing'
import { Toggle } from './Toggle'
import { TendMark } from './TendMark'

interface SidebarProps {
  data: AppData
  view: ViewId
  widgetBusy: boolean
  onView: (view: ViewId) => void
  onWidgetToggle: (enabled: boolean) => void
  onOpenSettings: (focusLists?: boolean) => void
  onOpenNotes: () => void
  notesOpen: boolean
}

export function Sidebar({
  data,
  view,
  widgetBusy,
  onView,
  onWidgetToggle,
  onOpenSettings,
  onOpenNotes,
  notesOpen,
}: SidebarProps) {
  const openTasks = data.tasks.filter((task) => !task.completed)
  const upcomingCount = openTasks.filter((task) => task.dueDate && task.dueDate > todayKey()).length
  const todayCount = openTasks.filter(
    (task) => task.dueDate === todayKey() || (task.dueDate && task.dueDate < yesterdayKey()),
  ).length
  const yesterdayCount = openTasks.filter((task) => task.dueDate === yesterdayKey()).length
  const completedCount = data.tasks.length - openTasks.length
  const overall = allDoneCount(data.tasks)
  const today = todayProgress(data.tasks)
  const progress = overall.total === 0 ? 0 : overall.done / overall.total
  const percent = Math.round(progress * 100)

  return (
    <aside className="sidebar">
      <div className="sidebar-scroll">
        <section className="sidebar-group" aria-label="Task views">
          <SidebarItem
            icon={<Sun size={16} />}
            label="Today"
            count={todayCount}
            active={view === 'today'}
            onClick={() => onView('today')}
          />
          <SidebarItem
            icon={<History size={16} />}
            label="Yesterday"
            count={yesterdayCount}
            active={view === 'yesterday'}
            onClick={() => onView('yesterday')}
          />
          <SidebarItem
            icon={<CalendarDays size={16} />}
            label="Upcoming"
            count={upcomingCount}
            active={view === 'upcoming'}
            onClick={() => onView('upcoming')}
          />
          <SidebarItem
            icon={<Layers3 size={16} />}
            label="All tasks"
            count={openTasks.length}
            active={view === 'all'}
            onClick={() => onView('all')}
          />
          <SidebarItem
            icon={<CheckCircle2 size={16} />}
            label="Completed"
            count={completedCount}
            active={view === 'completed'}
            onClick={() => onView('completed')}
          />
        </section>

        <section className="sidebar-lists" aria-label="Notes">
          <div className="sidebar-section-head"><span>Your space</span></div>
          <SidebarItem icon={<BookOpenText size={16} />} label="Notes"
            active={notesOpen} onClick={onOpenNotes} />
        </section>

        <section className="sidebar-lists" aria-label="Task lists">
          <div className="sidebar-section-head">
            <span>Lists</span>
            <button
              type="button"
              className="icon-button icon-button-quiet"
              aria-label="New list"
              title="New list"
              onClick={() => onOpenSettings(true)}
            >
              <Plus size={14} />
            </button>
          </div>
          {data.categories.map((category) => {
            const categoryView: ViewId = `category:${category.id}`
            return (
              <button
                type="button"
                key={category.id}
                className={`sidebar-item category-item ${view === categoryView ? 'is-active' : ''}`}
                onClick={() => onView(categoryView)}
              >
                <span
                  className="category-dot"
                  style={{ backgroundColor: category.color }}
                />
                <span className="sidebar-item-label">{category.name}</span>
                <span className="sidebar-item-count">
                  {openTaskCounts(data.tasks, category.id)}
                </span>
              </button>
            )
          })}
          {data.categories.length === 0 ? (
            <button
              type="button"
              className="sidebar-empty-add"
              onClick={() => onOpenSettings(true)}
            >
              <Plus size={13} />
              Create your first list
            </button>
          ) : null}
        </section>
      </div>

      <div className="sidebar-footer">
        <div className="overall-card">
          <ProgressRing progress={progress} size={42} stroke={2.4} className="overall-ring">
            <span className="overall-percent">{overall.total === 0 ? '—' : `${percent}`}</span>
          </ProgressRing>
          <div className="overall-copy">
            <span className="overall-title">
              {overall.total === 0
                ? 'A clean slate'
                : overall.done === overall.total
                  ? 'All clear'
                  : today.total > 0
                    ? `${today.done} of ${today.total} today`
                    : `${overall.done} of ${overall.total} done`}
            </span>
            <span className="overall-sub">Keep it light.</span>
          </div>
        </div>

        <div className="widget-card">
          <div className="widget-card-icon">
            <TendMark size={25} />
          </div>
          <div className="widget-card-copy">
            <span className="widget-card-title">Floating widget</span>
            <span className="widget-card-sub">
              {data.settings.widgetEnabled ? 'Living on your desktop' : 'Hidden from desktop'}
            </span>
          </div>
          <Toggle
            checked={data.settings.widgetEnabled}
            onChange={onWidgetToggle}
            label="Enable floating widget"
            disabled={widgetBusy}
          />
        </div>

        <button
          type="button"
          className="settings-link"
          onClick={() => onOpenSettings(false)}
        >
          <Settings2 size={15} />
          Settings
          <span className="settings-link-hint">Tray keeps running</span>
        </button>
      </div>
    </aside>
  )
}

interface SidebarItemProps {
  icon: ReactNode
  label: string
  count?: number
  active: boolean
  onClick: () => void
}

function SidebarItem({ icon, label, count, active, onClick }: SidebarItemProps) {
  return (
    <button
      type="button"
      className={`sidebar-item ${active ? 'is-active' : ''}`}
      onClick={onClick}
    >
      <span className="sidebar-item-icon">{icon}</span>
      <span className="sidebar-item-label">{label}</span>
      {count !== undefined ? <span className="sidebar-item-count">{count}</span> : null}
    </button>
  )
}
