import { ConcurrencyLimitController } from '@/utils/concurrency-limit'
import { promiseForSignal } from '@/utils/disposable'

export type AutoUpdateContext = { isInit: boolean; signal: AbortSignal }

/** Editor-owned automatic work. Start or schedule a round synchronously. Only flush waits for it. */
export interface IAutoUpdater {
  /** Called once on initialization and after each edit. Check signal under the session lock before writing. */
  update(ctx: AutoUpdateContext): void
  /** Skip any debounce and await work required by flushEdits(). Do not start a new round or flush the session recursively. */
  flush(): Promise<void>
}

/** Cancel queued work with its update round, but keep running tasks available to later rounds. */
export class KeyedTaskPool<K, V> {
  private readonly tasks = new Map<K, Promise<V>>()
  private readonly limit: ConcurrencyLimitController

  constructor(
    private readonly start: (key: K) => Promise<V>,
    maxConcurrency: number
  ) {
    this.limit = new ConcurrencyLimitController(maxConcurrency)
  }

  async run(key: K, signal: AbortSignal): Promise<V> {
    signal.throwIfAborted()
    const task =
      this.tasks.get(key) ??
      this.limit.run(() => {
        // Another caller may have started the same task while we were queued.
        const running = this.tasks.get(key)
        if (running) return running
        const promise = this.start(key).finally(() => this.tasks.delete(key))
        this.tasks.set(key, promise)
        return promise
      }, signal)
    return Promise.race([task, promiseForSignal(signal)])
  }
}
