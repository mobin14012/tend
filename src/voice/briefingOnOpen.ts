export function shouldReadBriefingOnOpen({
  enabled,
  visible,
  focused,
  pending,
  attempted,
  lastReadDate,
  today,
}: {
  enabled: boolean
  visible: boolean
  focused: boolean
  pending: boolean
  attempted: boolean
  lastReadDate: string | null
  today: string
}): boolean {
  return enabled && visible && focused && !pending && !attempted && lastReadDate !== today
}
