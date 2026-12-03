import { useEffect, useState } from 'react'
import type { Theme } from '../lib/types'

function systemTheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

export function useTheme(theme: Theme | undefined): 'light' | 'dark' {
  const [resolved, setResolved] = useState<'light' | 'dark'>(() => {
    const cached = localStorage.getItem('tend:resolved-theme')
    return cached === 'light' ? 'light' : 'dark'
  })

  useEffect(() => {
    if (!theme) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')

    const apply = () => {
      const next = theme === 'system' ? systemTheme() : theme
      setResolved(next)
      document.documentElement.dataset.theme = next
      document.documentElement.style.colorScheme = next
      localStorage.setItem('tend:resolved-theme', next)
    }

    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])

  return resolved
}
