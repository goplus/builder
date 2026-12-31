/**
 * @file Concurrency Limit
 * @desc Utility to limit concurrency of async tasks
 */

export class ConcurrencyLimitController {
  constructor(private maxConcurrency: number) {}

  private currentConcurrency = 0
  private waitingQueue = new Set<() => void>()

  /** Cancellation removes queued tasks. Once started, a task runs to completion. */
  async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    if (this.currentConcurrency >= this.maxConcurrency) {
      await new Promise<void>((resolve, reject) => {
        const resume = () => {
          signal?.removeEventListener('abort', cancel)
          resolve()
        }
        const cancel = () => {
          this.waitingQueue.delete(resume)
          reject(signal?.reason)
        }
        this.waitingQueue.add(resume)
        signal?.addEventListener('abort', cancel, { once: true })
      })
    }

    this.currentConcurrency++
    try {
      signal?.throwIfAborted()
      return await task()
    } finally {
      this.currentConcurrency--
      this.processNext()
    }
  }

  private processNext() {
    if (this.currentConcurrency < this.maxConcurrency) {
      const next = this.waitingQueue.values().next().value
      if (next) {
        this.waitingQueue.delete(next)
        next()
      }
    }
  }
}

/**
 * Run `fn` on each item, at most `maxConcurrency` at a time. After a failure no more items are started, and the first
 * error is thrown once the items already started have settled, so that nothing is still running when it is handled.
 */
export async function forEachConcurrently<T>(
  items: readonly T[],
  maxConcurrency: number,
  fn: (item: T, index: number) => Promise<void>
): Promise<void> {
  // Fewer than one at a time would run nothing, and resolve as though every item had run.
  if (!(maxConcurrency >= 1)) throw new RangeError(`maxConcurrency must be at least 1, not ${maxConcurrency}`)
  const state: { next: number; failure: { error: unknown } | null } = { next: 0, failure: null }
  async function work() {
    while (state.failure == null && state.next < items.length) {
      const index = state.next++
      try {
        await fn(items[index], index)
      } catch (error) {
        state.failure ??= { error }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(maxConcurrency, items.length) }, work))
  if (state.failure != null) throw state.failure.error
}
