// One recording plays at a time, through the speakers (H54, flow 4): starting one stops the one before. Its progress, 0
// to 1, is reported every frame, so a plate can show what has been heard. The samples are the page's own; nothing is
// stored here.
interface Playing {
  stop(): void
}

let current: Playing | null = null

export function canPlay(): boolean {
  return typeof AudioContext !== 'undefined'
}

/** Plays 16-bit samples at their rate; the returned function stops them. `onEnd` is called once, however it ends. */
export function play(pcm: Int16Array, rate: number, onProgress: (heard: number) => void, onEnd: () => void): () => void {
  current?.stop()
  const context = new AudioContext()
  const buffer = context.createBuffer(1, Math.max(1, pcm.length), rate)
  const samples = new Float32Array(buffer.length)
  for (let i = 0; i < pcm.length; i += 1) samples[i] = pcm[i]! / 32768
  buffer.copyToChannel(samples, 0)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  let frame = 0
  let ended = false
  const begin = context.currentTime
  const tick = () => {
    onProgress(Math.min(1, (context.currentTime - begin) / buffer.duration))
    if (!ended) frame = requestAnimationFrame(tick)
  }
  const playing: Playing = {
    stop() {
      if (ended) return
      ended = true
      cancelAnimationFrame(frame)
      source.onended = null
      try {
        source.stop()
      } catch {
        // it never started
      }
      void context.close()
      if (current === playing) current = null
      onEnd()
    },
  }
  source.onended = () => playing.stop()
  current = playing
  source.start()
  frame = requestAnimationFrame(tick)
  return () => playing.stop()
}
