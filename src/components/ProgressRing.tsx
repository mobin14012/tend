import type { CSSProperties, ReactNode } from 'react'

interface ProgressRingProps {
  progress: number
  size?: number
  stroke?: number
  children?: ReactNode
  className?: string
  trackOpacity?: number
}

export function ProgressRing({
  progress,
  size = 40,
  stroke = 2,
  children,
  className = '',
  trackOpacity = 0.16,
}: ProgressRingProps) {
  const safeProgress = Math.max(0, Math.min(1, progress))
  return (
    <span
      className={`progress-ring ${className}`}
      style={{ width: size, height: size } as CSSProperties}
    >
      <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true">
        <circle
          cx="20"
          cy="20"
          r={18}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          opacity={trackOpacity}
        />
        <circle
          cx="20"
          cy="20"
          r={18}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray={`${safeProgress * 100} 100`}
          transform="rotate(-90 20 20)"
          className="progress-ring-value"
        />
      </svg>
      {children ? <span className="progress-ring-center">{children}</span> : null}
    </span>
  )
}
