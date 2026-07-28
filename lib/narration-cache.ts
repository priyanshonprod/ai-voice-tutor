/**
 * Narration prefetch cache — multi-topic buffer of SSE narration streams.
 *
 * Scope: two demo topics (Surface Areas & Volumes, Circles & Tangents).
 * Both can be pre-warmed simultaneously so opening either from the picker
 * is instant.
 *
 * Lifecycle:
 *   1. Picker mounts → prefetch(both topics) fires two real narrate POSTs.
 *   2. Each response body is drained into per-topic `chunks` as it arrives.
 *   3. Session page calls consume(topic) on mount. If cached, we get a
 *      Response whose body streams the buffered chunks (already-arrived)
 *      then pipes any still-in-flight bytes from the original body.
 *   4. Cache holds one entry per topic. Re-calling prefetch for the same
 *      topic is a no-op unless the previous attempt errored.
 */

const ALLOWED = new Set<string>(['Surface Areas & Volumes', 'Circles & Tangents'])

interface CacheEntry {
  topic: string
  chunks: Uint8Array[]
  done: boolean
  error: Error | null
  controller: AbortController
  reader: ReadableStreamDefaultReader<Uint8Array> | null
  startedAt: number
  waiters: Set<() => void>
}

const cache = new Map<string, CacheEntry>()

export function isPrefetchable(topic: string): boolean {
  return ALLOWED.has(topic)
}

export function prefetch(topic: string): void {
  if (!isPrefetchable(topic)) return
  const existing = cache.get(topic)
  if (existing && !existing.error) return

  if (existing) {
    try { existing.controller.abort() } catch { /* ignore */ }
  }

  const controller = new AbortController()
  const entry: CacheEntry = {
    topic,
    chunks: [],
    done: false,
    error: null,
    controller,
    reader: null,
    startedAt: Date.now(),
    waiters: new Set(),
  }
  cache.set(topic, entry)

  ;(async () => {
    try {
      const res = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'narrate',
          topic,
          currentStepIndex: 0,
          totalSteps: 8,
          lastBoardText: '',
        }),
        signal: controller.signal,
      })
      if (!res.ok || !res.body) throw new Error(`narrate ${res.status}`)
      const reader = res.body.getReader()
      entry.reader = reader
      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          entry.done = true
          for (const w of Array.from(entry.waiters)) w()
          break
        }
        if (value) {
          entry.chunks.push(value)
          for (const w of Array.from(entry.waiters)) w()
        }
      }
    } catch (err) {
      if (cache.get(topic) === entry) {
        entry.error = err instanceof Error ? err : new Error(String(err))
        entry.done = true
        for (const w of Array.from(entry.waiters)) w()
      }
    }
  })()
}

/**
 * Consume the cache for `topic`. Returns a Response whose body streams the
 * buffered chunks then any still-arriving bytes. Returns null if not cached.
 * After consumption, the entry is released so a future visit re-prefetches.
 */
export function consume(topic: string): Response | null {
  const entry = cache.get(topic)
  if (!entry) return null

  // If prefetch errored (rate limit, network, etc), do NOT serve the failed cache.
  // Returning null forces the caller to make a fresh fetch — the lesson still starts.
  if (entry.error) {
    cache.delete(topic)
    return null
  }

  cache.delete(topic)

  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      for (const c of entry.chunks) ctrl.enqueue(c)
      if (entry.done) {
        if (entry.error) { ctrl.error(entry.error); return }
        ctrl.close()
        return
      }
      let lastIdx = entry.chunks.length
      const onUpdate = () => {
        while (lastIdx < entry.chunks.length) {
          ctrl.enqueue(entry.chunks[lastIdx++])
        }
        if (entry.done) {
          entry.waiters.delete(onUpdate)
          if (entry.error) ctrl.error(entry.error)
          else ctrl.close()
        }
      }
      entry.waiters.add(onUpdate)
    },
    cancel() {
      try { entry.controller.abort() } catch { /* ignore */ }
    },
  })

  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}
