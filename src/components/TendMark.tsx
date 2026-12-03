interface TendMarkProps {
  size?: number
  className?: string
}

export function TendMark({ size = 30, className }: TendMarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="38"
        height="38"
        rx="12.5"
        className="mark-face"
      />
      <path
        d="M11.75 20.75L17.1 26L28.5 13.9"
        className="mark-check"
        strokeWidth="2.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="30.5" cy="9.7" r="2.25" className="mark-dot" />
    </svg>
  )
}

export function TendWordmark() {
  return (
    <span className="wordmark">
      <TendMark size={28} />
      <span>tend</span>
    </span>
  )
}
