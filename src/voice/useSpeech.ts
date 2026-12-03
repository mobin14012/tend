import { useCallback, useEffect, useState } from 'react'
import type { Settings } from '../lib/types'

export function useSpeech() {
  const [status, setStatus] = useState<'idle' | 'speaking' | 'paused'>('idle')
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!('speechSynthesis' in window)) return
    const refresh = () => setVoices(window.speechSynthesis.getVoices())
    refresh()
    window.speechSynthesis.addEventListener('voiceschanged', refresh)
    return () => {
      window.speechSynthesis.cancel()
      window.speechSynthesis.removeEventListener('voiceschanged', refresh)
    }
  }, [])

  const stop = useCallback(() => {
    window.speechSynthesis?.cancel()
    setStatus('idle')
  }, [])

  const speak = useCallback((text: string, settings: Settings) => {
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      setMessage('Speech playback is not available in this WebView.')
      return false
    }
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.rate = settings.speechRate
    utterance.volume = settings.speechVolume
    const voice = window.speechSynthesis.getVoices().find((item) => item.voiceURI === settings.voiceName)
    if (voice) utterance.voice = voice
    else if (settings.voiceName) setMessage('Selected voice is unavailable; using the system default.')
    utterance.lang = voice?.lang ?? (settings.voiceLanguage === 'bn' ? 'bn-BD' : 'en-US')
    utterance.onend = () => setStatus('idle')
    utterance.onerror = (event) => {
      setStatus('idle')
      if (event.error !== 'interrupted' && event.error !== 'canceled') setMessage('Speech playback failed. Check your system voice settings.')
    }
    setStatus('speaking')
    window.speechSynthesis.speak(utterance)
    return true
  }, [])

  const togglePause = () => {
    if (status === 'paused') { window.speechSynthesis.resume(); setStatus('speaking') }
    else if (status === 'speaking') { window.speechSynthesis.pause(); setStatus('paused') }
  }
  return { status, voices, message, speak, stop, togglePause }
}
