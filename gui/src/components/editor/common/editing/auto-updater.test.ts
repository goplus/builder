import { expect, it, vi } from 'vitest'
import { deferred } from '../test'
import { KeyedTaskPool } from './auto-updater'

it('shares a running task at capacity and drops queued work from a cancelled round', async () => {
  const read = deferred<number>()
  const start = vi.fn((_key: string) => read.promise)
  const tasks = new KeyedTaskPool(start, 1)
  const first = new AbortController()
  const running = tasks.run('a', first.signal)
  const queued = tasks.run('b', first.signal)
  first.abort()
  await expect(running).rejects.toBe(first.signal.reason)
  await expect(queued).rejects.toBe(first.signal.reason)

  const current = new AbortController()
  const shared = tasks.run('a', current.signal)
  read.resolve(42)
  await expect(shared).resolves.toBe(42)
  await tasks.run('c', current.signal)
  expect(start.mock.calls).toEqual([['a'], ['c']])
})
