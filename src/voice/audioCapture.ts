const MAX_SECONDS = 45
const SAMPLE_RATE = 16_000

export interface Recording {
  stop: () => void
  cancel: () => void
}

function writeWav(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  for (const [offset, text] of [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']] as const) {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  view.setUint32(4, bytes.length - 8, true)
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, SAMPLE_RATE, true)
  view.setUint32(28, SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, value < 0 ? value * 32768 : value * 32767, true)
  }
  return bytes
}

export async function convertToWav(blob: Blob): Promise<Uint8Array> {
  if (blob.size < 100) throw new Error('The recording was empty or too short. Please try again.')
  const context = new AudioContext()
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer())
    if (decoded.duration < 0.2) throw new Error('Please speak for a little longer and try again.')
    const frames = Math.ceil(decoded.duration * SAMPLE_RATE)
    const offline = new OfflineAudioContext(1, frames, SAMPLE_RATE)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start()
    const rendered = await offline.startRendering()
    return writeWav(rendered.getChannelData(0))
  } catch (cause) {
    if (cause instanceof DOMException) throw new Error('Could not decode the microphone recording. Try a different microphone.')
    throw cause
  } finally {
    await context.close()
  }
}

export async function startRecording(
  onAudio: (audio: Uint8Array) => void,
  onError: (message: string) => void,
  onLimit: () => void,
  deviceId?: string,
): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined' || typeof AudioContext === 'undefined') {
    throw new Error('Microphone recording is unavailable in this WebView. Check your Windows microphone permissions and WebView2 installation.')
  }
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true })
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'NotAllowedError') throw new Error('Microphone access was denied. Allow Tend in Windows Privacy & security → Microphone and try again.')
    if (cause instanceof DOMException && (cause.name === 'NotFoundError' || cause.name === 'OverconstrainedError')) throw new Error('No microphone was found. Connect one or choose another in Voice & sound settings.')
    throw new Error('Could not start the microphone. Check Windows microphone permissions and try again.')
  }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type))
  if (!mime) {
    stream.getTracks().forEach((track) => track.stop())
    throw new Error('This WebView does not support recording a readable audio format.')
  }
  const chunks: Blob[] = []
  let cancelled = false
  let timer: number | undefined
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, { mimeType: mime })
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }
    recorder.onerror = () => {
      window.clearTimeout(timer)
      stream.getTracks().forEach((track) => track.stop())
      onError('Microphone recording was interrupted. Please try again.')
    }
    recorder.onstop = () => {
      window.clearTimeout(timer)
      stream.getTracks().forEach((track) => track.stop())
      if (cancelled) return
      void convertToWav(new Blob(chunks, { type: recorder.mimeType }))
        .then(onAudio).catch((cause: unknown) => onError(cause instanceof Error ? cause.message : String(cause)))
    }
    recorder.start()
  } catch {
    stream.getTracks().forEach((track) => track.stop())
    throw new Error('Could not start recording. Please try a different microphone.')
  }
  const stop = () => {
    if (recorder.state !== 'inactive') recorder.stop()
    // Release hardware as soon as Stop is pressed, not after encoding.
    stream.getTracks().forEach((track) => track.stop())
  }
  timer = window.setTimeout(() => { onLimit(); stop() }, MAX_SECONDS * 1000)
  return {
    stop,
    cancel: () => { cancelled = true; stop() },
  }
}
