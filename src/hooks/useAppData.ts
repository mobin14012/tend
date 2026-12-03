import { useCallback, useEffect, useState } from 'react'
import type { UnlistenFn } from '@tauri-apps/api/event'
import { api, listenForData } from '../lib/api'
import type { AppData } from '../lib/types'

interface AppDataState {
  data: AppData | null
  error: string | null
  setData: (data: AppData) => void
  reload: () => Promise<void>
}

export function useAppData(): AppDataState {
  const [data, setData] = useState<AppData | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const next = await api.getAppData()
      setData(next)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [])

  useEffect(() => {
    let active = true
    let unlisten: UnlistenFn | undefined

    listenForData((next) => {
      if (active) {
        setData(next)
        setError(null)
      }
    })
      .then((dispose) => {
        if (active) unlisten = dispose
        else dispose()
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : String(cause))
      })

    void reload()

    return () => {
      active = false
      unlisten?.()
    }
  }, [reload])

  return { data, error, setData, reload }
}
