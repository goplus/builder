import { createApp, defineComponent, h, nextTick, ref, useTemplateRef, type App } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin, onlineManager } from '@tanstack/vue-query'
import { onTestFinished, afterEach, describe, it, expect, vi } from 'vitest'
import { type ProgressReportParams } from '../progress'
import { ActionException, Cancelled, DefaultException } from '../exception'
import { createI18n } from '../i18n'
import {
  createResolvedQueryRet,
  followQuery,
  untilLoaded,
  useQuery,
  useQueryV2,
  composeQuery,
  useQueryWithCache,
  useInfiniteQueryWithCache,
  useQueryCache,
  type QueryContext,
  type QueryRet,
  QueryMode
} from './index'
import { withSetup } from '../test'

describe('createResolvedQueryRet', () => {
  it('provides completed query state for existing data and keeps reactive data current', async () => {
    const data = ref('first')
    const queryRet = createResolvedQueryRet(data)
    expect(await untilLoaded(queryRet)).toBe('first')
    expect(queryRet.isLoading.value).toBe(false)
    expect(queryRet.error.value).toBeNull()
    expect(queryRet.progress.value.percentage).toBe(1)
    data.value = 'second'
    queryRet.refetch()
    expect(await untilLoaded(queryRet)).toBe('second')
    expect(await untilLoaded(createResolvedQueryRet(() => 'fixed'))).toBe('fixed')
  })
})

describe('useQuery', () => {
  it.each(['auto', 'refetch'] as const)('resets progress and ignores stale reports on %s fetch', async (source) => {
    const input = ref(0)
    const contexts: QueryContext[] = []
    const ret = withSetup(() =>
      useQuery({
        queryFn: async (ctx) => {
          const value = input.value
          contexts.push(ctx)
          return value
        }
      })
    )

    await flushPromises()
    contexts[0].reporter.report({ percentage: 0.8, timeLeft: 100, desc: { en: 'Loading', zh: '加载中' } })
    expect(ret.progress.value.percentage).toBe(0.8)

    if (source === 'auto') input.value++
    else ret.refetch()
    await flushPromises()
    expect(contexts[0].signal.aborted).toBe(true)
    expect(contexts[1].source).toBe(source)
    expect(ret.progress.value).toEqual({ percentage: 0, timeLeft: null, desc: null })

    contexts[1].reporter.report(0.2)
    contexts[0].reporter.report(1)
    expect(ret.progress.value.percentage).toBe(0.2)
  })

  it('keeps previous data during refetch by default', async () => {
    let resolveNext!: (value: string) => void
    let callCount = 0
    const ret = withSetup(() =>
      useQuery({
        queryFn: async () => {
          if (++callCount === 1) return 'first'
          return new Promise<string>((resolve) => (resolveNext = resolve))
        }
      })
    )

    await flushPromises()
    ret.refetch()
    expect(ret.data.value).toBe('first')

    resolveNext('second')
    await flushPromises()
    expect(ret.data.value).toBe('second')
  })

  it('clears previous data in blocking refresh mode', async () => {
    let resolveNext!: (value: string) => void
    let callCount = 0
    const ret = withSetup(() =>
      useQuery({
        queryFn: async () => {
          if (++callCount === 1) return 'first'
          return new Promise<string>((resolve) => (resolveNext = resolve))
        },
        failureSummaryMessage: { en: 'Failed to load data', zh: '加载数据失败' },
        mode: QueryMode.BlockingRefresh
      })
    )

    await flushPromises()
    ret.refetch()
    expect(ret.data.value).toBe(null)

    resolveNext('second')
    await flushPromises()
    expect(ret.data.value).toBe('second')
  })

  it.each([
    [undefined, null],
    [QueryMode.BackgroundRefresh, 'first']
  ] as const)('useQueryV2 refreshes with mode %s', async (mode, expected) => {
    const next = deferred<string>()
    const ret = withSetup(() =>
      useQueryV2({
        mode,
        queryFn: vi.fn().mockResolvedValueOnce('first').mockReturnValueOnce(next.promise)
      })
    )
    await flushPromises()
    ret.refetch()
    expect(ret.data.value).toBe(expected)
    next.resolve('second')
    await flushPromises()
    expect(ret.data.value).toBe('second')
  })

  it.each([QueryMode.BlockingRefresh, 'legacy'] as const)(
    'handles the previous error on retry in mode %s',
    async (mode) => {
      const error = new Error('failed')
      let finish!: (value: string) => void
      const query = vi
        .fn()
        .mockRejectedValueOnce(error)
        .mockImplementationOnce(() => new Promise<string>((resolve) => (finish = resolve)))
      const ret = withSetup(() =>
        useQuery({
          queryFn: query,
          mode
        })
      )
      await flushPromises()
      expect(ret.error.value?.cause).toBe(error)

      const failure = ret.error.value
      ret.refetch()
      expect(ret.isLoading.value).toBe(true)
      expect(ret.error.value).toBe(mode === QueryMode.BlockingRefresh ? null : failure)
      finish('recovered')
      await flushPromises()
      expect(ret.data.value).toBe('recovered')
      expect(ret.error.value).toBeNull()
    }
  )

  it('does not collect reactive reads from the previous query cleanup', async () => {
    const queryInput = ref(1)
    const cleanupOnly = ref(0)
    const cleanup = vi.fn(() => cleanupOnly.value)
    const queryFn = vi.fn(async (ctx: QueryContext) => {
      const input = queryInput.value
      ctx.signal.addEventListener('abort', cleanup, { once: true })
      return input
    })
    const ret = withSetup(() =>
      useQuery({
        queryFn
      })
    )

    await flushPromises()
    expect(queryFn).toHaveBeenCalledTimes(1)

    queryInput.value = 2
    await flushPromises()
    expect(cleanup).toHaveBeenCalledTimes(1)
    expect(queryFn).toHaveBeenCalledTimes(2)
    expect(ret.data.value).toBe(2)

    cleanupOnly.value++
    await flushPromises()
    expect(queryFn).toHaveBeenCalledTimes(2)
    expect(ret.data.value).toBe(2)
  })

  it('aborts the failed query signal and allows refetch', async () => {
    const error = new Error('failed')
    const signals: AbortSignal[] = []
    const cleanup = vi.fn()
    const ret = withSetup(() =>
      useQuery({
        queryFn: async (ctx) => {
          signals.push(ctx.signal)
          ctx.signal.addEventListener('abort', cleanup, { once: true })
          if (signals.length === 1) throw error
          return 'ok'
        }
      })
    )

    await flushPromises()
    expect(ret.error.value?.cause).toBe(error)
    expect(signals[0].aborted).toBe(true)
    expect(cleanup).toHaveBeenCalledTimes(1)

    ret.refetch()
    await flushPromises()
    expect(ret.data.value).toBe('ok')
    expect(ret.error.value).toBe(null)
    expect(signals[1].aborted).toBe(false)
  })

  it('should discard stale results when queryFn ignores abort signal', async () => {
    // This test simulates the race condition where queryFn ignores the abort signal
    let resolveFirst: (value: string) => void
    let resolveSecond: (value: string) => void

    const queryFn = vi.fn(async () => {
      // Intentionally ignore the abort signal to simulate the issue
      return new Promise<string>((resolve) => {
        if (queryFn.mock.calls.length === 1) {
          resolveFirst = resolve
        } else {
          resolveSecond = resolve
        }
      })
    })

    const [ret] = withSetup(() => {
      const ret = useQuery({
        queryFn
      })
      return [ret] as const
    })

    await flushPromises()
    expect(queryFn).toHaveBeenCalledTimes(1)
    expect(ret.isLoading.value).toBe(true)

    // Trigger a second query before the first one completes
    ret.refetch()
    await flushPromises()
    expect(queryFn).toHaveBeenCalledTimes(2)
    expect(ret.isLoading.value).toBe(true)

    // Resolve the second query first (newer query)
    resolveSecond!('second')
    await flushPromises()
    expect(ret.data.value).toBe('second')
    expect(ret.isLoading.value).toBe(false)

    // Now resolve the first query (stale query) - it should be discarded
    resolveFirst!('first')
    await flushPromises()
    // The data should still be 'second', not 'first'
    expect(ret.data.value).toBe('second')
    expect(ret.isLoading.value).toBe(false)
  })

  it('should discard stale errors when queryFn ignores abort signal', async () => {
    let rejectFirst: (error: Error) => void
    let resolveSecond: (value: string) => void
    const signals: AbortSignal[] = []

    const queryFn = vi.fn(async (ctx: QueryContext) => {
      signals.push(ctx.signal)
      return new Promise<string>((resolve, reject) => {
        if (queryFn.mock.calls.length === 1) {
          rejectFirst = reject
        } else {
          resolveSecond = resolve
        }
      })
    })

    const [ret] = withSetup(() => {
      const ret = useQuery({
        queryFn
      })
      return [ret] as const
    })

    await flushPromises()
    expect(queryFn).toHaveBeenCalledTimes(1)

    // Trigger a second query
    ret.refetch()
    await flushPromises()
    expect(queryFn).toHaveBeenCalledTimes(2)

    // Resolve the second query with success
    resolveSecond!('success')
    await flushPromises()
    expect(ret.data.value).toBe('success')
    expect(ret.error.value).toBe(null)
    expect(ret.isLoading.value).toBe(false)

    // Reject the first query with an error - it should be discarded
    const staleError = new Error('stale error')
    rejectFirst!(staleError)
    await flushPromises()
    // The error should not be set, data should still be 'success'
    expect(ret.data.value).toBe('success')
    expect(ret.error.value).toBe(null)
    expect(ret.isLoading.value).toBe(false)
    expect(signals[1].aborted).toBe(false)
  })

  it('should handle multiple rapid refetches correctly', async () => {
    const results = ['first', 'second', 'third']
    const resolvers: Array<(value: string) => void> = []

    const queryFn = vi.fn(async () => {
      return new Promise<string>((resolve) => {
        resolvers.push(resolve)
      })
    })

    const [ret] = withSetup(() => {
      const ret = useQuery({
        queryFn
      })
      return [ret] as const
    })

    await flushPromises()

    // Trigger two more queries rapidly
    ret.refetch()
    await flushPromises()
    ret.refetch()
    await flushPromises()

    expect(queryFn).toHaveBeenCalledTimes(3)
    expect(ret.isLoading.value).toBe(true)

    // Resolve in reverse order: third, first, second
    resolvers[2]!(results[2])
    await flushPromises()
    expect(ret.data.value).toBe('third')
    expect(ret.isLoading.value).toBe(false)

    resolvers[0]!(results[0])
    await flushPromises()
    expect(ret.data.value).toBe('third') // Should still be 'third'

    resolvers[1]!(results[1])
    await flushPromises()
    expect(ret.data.value).toBe('third') // Should still be 'third'
  })
})

describe('followQuery', () => {
  it('follows the mounted child when a component exposing a query is replaced', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    const loaders = [vi.fn(() => first.promise), vi.fn(() => second.promise)]
    const selected = ref<number | null>(null)
    const Child = defineComponent({
      props: { index: { type: Number, required: true } },
      setup(props, { expose }) {
        expose({ initQuery: useQueryV2({ queryFn: loaders[props.index] }) })
        return () => null
      }
    })
    let parent!: QueryRet<string>
    const wrapper = mount(
      defineComponent({
        setup() {
          const child = useTemplateRef<{ initQuery: QueryRet<string> }>('child')
          const childQuery = followQuery(() => child.value?.initQuery)
          parent = useQueryV2({
            queryKey: ['parent'],
            queryFn: (ctx) => composeQuery(ctx, childQuery)
          })
          return () =>
            selected.value == null ? null : h(Child, { key: selected.value, index: selected.value, ref: 'child' })
        }
      })
    )
    try {
      await flushPromises()
      expect(parent.isLoading.value).toBe(true)
      selected.value = 0
      await flushPromises()
      expect(loaders[0]).toHaveBeenCalledOnce()
      selected.value = 1
      await flushPromises()
      first.resolve('old editor')
      await flushPromises()
      expect(state(parent)).toEqual({ data: null, error: null, loading: true })
      second.resolve('current editor')
      await flushPromises()
      expect(parent.data.value).toBe('current editor')
      parent.refetch()
      await flushPromises()
      expect(loaders[0]).toHaveBeenCalledOnce()
      expect(loaders[1]).toHaveBeenCalledTimes(2)
      selected.value = null
      await flushPromises()
      expect(state(parent)).toEqual({ data: null, error: null, loading: true })
    } finally {
      wrapper.unmount()
    }
  })
})

describe('composeQuery', () => {
  it('retries a failed nested dependency once and reuses successful siblings', async () => {
    const loadProject = vi.fn(async () => 'project')
    const loadMonaco = vi.fn(async () => 'monaco').mockRejectedValueOnce(new Error('offline'))
    const root = withSetup(() => {
      const project = useQueryV2({ queryFn: loadProject })
      const monaco = useQueryV2({ queryFn: loadMonaco })
      const editor = useQueryV2({ queryFn: (ctx) => composeQuery(ctx, monaco) })
      const currentEditor = followQuery(() => editor)
      return useQueryV2({
        queryFn: (ctx) => Promise.all([composeQuery(ctx, project), composeQuery(ctx, currentEditor)])
      })
    })
    await flushPromises()
    expect(root.error.value?.cause).toEqual(new Error('offline'))
    root.refetch({ failedOnly: true })
    await flushPromises()
    expect(root.data.value).toEqual(['project', 'monaco'])
    expect(loadMonaco).toHaveBeenCalledTimes(2)
    expect(loadProject).toHaveBeenCalledOnce()
  })

  it('retries the parent operation when its dependencies succeeded', async () => {
    const load = vi.fn(async () => 'loaded')
    const finish = vi
      .fn((value: string) => value)
      .mockImplementationOnce(() => {
        throw new Error('initialization failed')
      })
    const parent = withSetup(() => {
      const child = useQueryV2({ queryFn: load })
      return useQueryV2({ queryFn: async (ctx) => finish(await composeQuery(ctx, child)) })
    })
    await flushPromises()
    expect(parent.error.value?.cause).toEqual(new Error('initialization failed'))
    parent.refetch({ failedOnly: true })
    await flushPromises()
    expect(parent.data.value).toBe('loaded')
    expect(load).toHaveBeenCalledOnce()
  })

  it('propagates changes, errors and refetch through three levels', async () => {
    const input = ref(1)
    const leafFn = vi.fn(async () => {
      if (input.value === 3) throw new Error('leaf failed')
      return input.value
    })
    const [middle, root] = withSetup(() => {
      const leaf = useQuery({ queryFn: leafFn })
      const middle = useQuery({
        queryKey: ['middle'],
        mode: QueryMode.BlockingRefresh,
        queryFn: async (ctx) => (await composeQuery(ctx, leaf)) * 2
      })
      const root = useQuery({
        queryKey: ['root'],
        mode: QueryMode.BlockingRefresh,
        queryFn: async (ctx) => (await composeQuery(ctx, middle)) + 1
      })
      return [middle, root] as const
    })

    await flushPromises()
    expect(root.data.value).toBe(3)

    input.value = 2
    await flushPromises()
    expect(middle.data.value).toBe(4)
    expect(root.data.value).toBe(5)

    root.refetch()
    expect(state(root)).toEqual({ data: null, error: null, loading: true })
    await flushPromises()
    expect(leafFn).toHaveBeenCalledTimes(3)
    expect(root.data.value).toBe(5)

    input.value = 3
    await flushPromises()
    expect(root.data.value).toBeNull()
    expect(root.error.value?.cause).toEqual(new Error('leaf failed'))

    input.value = 4
    await flushPromises()
    expect(middle.data.value).toBe(8)
    expect(state(root)).toEqual({ data: 9, error: null, loading: false })
  })

  it('should work well', async () => {
    const valueRef = ref(0)
    const [queryFn1, ret1, queryFn2, ret2] = withSetup(() => {
      const queryFn1 = vi.fn(async () => valueRef.value)
      const ret1 = useQuery({
        queryFn: queryFn1
      })
      const queryFn2 = vi.fn(async (ctx: QueryContext) => composeQuery(ctx, ret1))
      const ret2 = useQuery({
        queryFn: queryFn2
      })
      return [queryFn1, ret1, queryFn2, ret2] as const
    })
    expect(ret2.isLoading.value).toBe(true)
    expect(ret2.data.value).toBe(null)
    expect(ret2.error.value).toBe(null)

    await flushPromises()
    expect(ret2.isLoading.value).toBe(false)
    expect(ret2.data.value).toBe(0)
    expect(ret2.error.value).toBe(null)
    expect(queryFn1).toHaveBeenCalledTimes(1)
    expect(queryFn2).toHaveBeenCalledTimes(2)

    valueRef.value++
    await flushPromises()
    expect(ret1.isLoading.value).toBe(false)
    expect(ret1.data.value).toBe(1)
    expect(ret1.error.value).toBe(null)
    expect(ret2.isLoading.value).toBe(false)
    expect(ret2.data.value).toBe(1)
    expect(ret2.error.value).toBe(null)
    expect(queryFn1).toHaveBeenCalledTimes(2)
    expect(queryFn2).toHaveBeenCalledTimes(4)

    ret1.refetch()
    await flushPromises()
    expect(ret2.isLoading.value).toBe(false)
    expect(ret2.data.value).toBe(1)
    expect(ret2.error.value).toBe(null)
    expect(queryFn1).toHaveBeenCalledTimes(3)
    expect(queryFn2).toHaveBeenCalledTimes(6)

    ret2.refetch()
    await flushPromises()
    expect(ret2.isLoading.value).toBe(false)
    expect(ret2.data.value).toBe(1)
    expect(ret2.error.value).toBe(null)
    expect(queryFn1).toHaveBeenCalledTimes(4)
    expect(queryFn2).toHaveBeenCalledTimes(8)
  })

  function makeErrorFn(times: number, err: unknown) {
    return async (ctx: QueryContext) => {
      await Promise.resolve()
      ctx.signal.throwIfAborted()
      times--
      if (times >= 0) throw err
      return 'ok'
    }
  }

  it('should work well with exception', async () => {
    const err = new Error('test')
    const errFn = vi.fn(makeErrorFn(3, err))
    const [ret1, ret2] = withSetup(() => {
      const ret1 = useQuery({
        queryFn: errFn
      })
      const ret2 = useQuery({
        queryFn: async (ctx: QueryContext) => composeQuery(ctx, ret1)
      })
      return [ret1, ret2] as const
    })

    await flushPromises()
    expect(ret2.isLoading.value).toBe(false)
    expect(ret2.data.value).toBe(null)
    expect(ret2.error.value?.cause).toBe(err)
    expect(errFn).toHaveBeenCalledTimes(1)

    ret2.refetch()
    await flushPromises()
    expect(ret2.isLoading.value).toBe(false)
    expect(ret2.data.value).toBe(null)
    expect(ret2.error.value?.cause).toBe(err)
    expect(errFn).toHaveBeenCalledTimes(2)

    ret1.refetch()
    await flushPromises()
    expect(ret2.isLoading.value).toBe(false)
    expect(ret2.data.value).toBe(null)
    expect(ret2.error.value?.cause).toBe(err)
    expect(errFn).toHaveBeenCalledTimes(3)

    ret2.refetch()
    await flushPromises()
    expect(ret2.isLoading.value).toBe(false)
    expect(ret2.data.value).toBe('ok')
    expect(ret2.error.value).toBe(null)
    expect(errFn).toHaveBeenCalledTimes(4)
  })

  it('should work well with multiple dependencies', async () => {
    const err1 = new Error('test1')
    const err2 = new Error('test2')
    const ret3 = withSetup(() => {
      const ret1 = useQuery({
        queryFn: makeErrorFn(1, err1)
      })
      const ret2 = useQuery({
        queryFn: makeErrorFn(2, err2)
      })
      const ret3 = useQuery({
        queryFn: async (ctx: QueryContext) => Promise.all([composeQuery(ctx, ret1), composeQuery(ctx, ret2)])
      })
      return ret3
    })

    await flushPromises()
    expect(ret3.isLoading.value).toBe(false)
    expect(ret3.data.value).toBe(null)
    expect(ret3.error.value?.cause).toBe(err1)

    ret3.refetch()
    await flushPromises()
    expect(ret3.isLoading.value).toBe(false)
    expect(ret3.data.value).toBe(null)
    expect(ret3.error.value?.cause).toBe(err2)

    ret3.refetch()
    await flushPromises()
    expect(ret3.isLoading.value).toBe(false)
    expect(ret3.data.value).toEqual(['ok', 'ok'])
    expect(ret3.error.value).toBe(null)
  })

  it('should work well with progress', async () => {
    let report1!: (p: ProgressReportParams) => void, report2!: (p: ProgressReportParams) => void
    let resolve1!: () => void, resolve2!: () => void
    const [ret1, ret2, ret3] = withSetup(() => {
      const ret1 = useQuery({
        queryFn: async (ctx: QueryContext) => {
          report1 = (p) => ctx.reporter.report(p)
          await new Promise<void>((r) => (resolve1 = r))
        }
      })
      const ret2 = useQuery({
        queryFn: async (ctx: QueryContext) => {
          report2 = (p) => ctx.reporter.report(p)
          await new Promise<void>((r) => (resolve2 = r))
        }
      })
      const ret3 = useQuery({
        queryFn: async (ctx: QueryContext) => {
          await Promise.all([
            composeQuery(ctx, ret1, [{ en: '1', zh: '1' }, 1]),
            composeQuery(ctx, ret2, [{ en: '2', zh: '2' }, 3])
          ])
        }
      })
      return [ret1, ret2, ret3] as const
    })

    report1({ percentage: 0.4, desc: null })
    await nextTick()
    expect(ret1.progress.value.percentage).toBeCloseTo(0.4)
    expect(ret2.progress.value.percentage).toBeCloseTo(0)
    expect(ret3.progress.value.percentage).toBeCloseTo(0.1)
    expect(ret3.progress.value.desc).toEqual({ en: '1', zh: '1' })

    report2({ percentage: 0.8, desc: null })
    await nextTick()
    expect(ret1.progress.value.percentage).toBeCloseTo(0.4)
    expect(ret2.progress.value.percentage).toBeCloseTo(0.8)
    expect(ret3.progress.value.percentage).toBeCloseTo(0.7)
    expect(ret3.progress.value.desc).toEqual({ en: '1', zh: '1' })

    resolve1()
    await flushPromises()
    expect(ret1.progress.value.percentage).toBeCloseTo(0.4)
    expect(ret2.progress.value.percentage).toBeCloseTo(0.8)
    expect(ret3.progress.value.percentage).toBeCloseTo(0.85)
    expect(ret3.progress.value.desc).toEqual({ en: '2', zh: '2' })

    resolve2()
    await flushPromises()
    expect(ret1.progress.value.percentage).toBeCloseTo(0.4)
    expect(ret2.progress.value.percentage).toBeCloseTo(0.8)
    expect(ret3.progress.value.percentage).toBeCloseTo(1)
    expect(ret3.progress.value.desc).toBeNull()
  })
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const apps: App[] = []
const clients: QueryClient[] = []
function client() {
  const result = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } }
  })
  clients.push(result)
  return result
}
function setup<T>(queryClient: QueryClient, fn: () => T) {
  let result!: T
  const app = createApp({
    setup: () => {
      result = fn()
      return () => null
    }
  })
  app.use(VueQueryPlugin, { queryClient })
  app.mount(document.createElement('div'))
  apps.push(app)
  return result
}
function state(query: ReturnType<typeof useQueryWithCache>) {
  return { data: query.data.value, error: query.error.value, loading: query.isLoading.value }
}

afterEach(() => {
  apps.splice(0).forEach((app) => app.unmount())
  clients.splice(0).forEach((queryClient) => queryClient.clear())
  onlineManager.setOnline(true)
})

describe('query error contract', () => {
  function failingQuery(kind: 'ordinary' | QueryMode, cause: unknown, summary?: { en: string; zh: string }) {
    return setup(client(), () => {
      const queryFn = async () => {
        throw cause
      }
      return kind === 'ordinary'
        ? useQuery({
            queryFn,
            failureSummaryMessage: summary
          })
        : useQueryWithCache({ queryKey: ['error-contract'], queryFn, mode: kind, failureSummaryMessage: summary })
    })
  }

  it.each(['ordinary', QueryMode.BackgroundRefresh, QueryMode.Snapshot] as const)(
    'provides translatable errors without a summary in %s',
    async (kind) => {
      const existing = new ActionException(new Error('original'), { en: 'Existing message', zh: '已有提示' })
      for (const cause of [
        new Error('network failed'),
        'unexpected rejection',
        new DefaultException({ en: 'Unavailable', zh: '不可用' }),
        existing
      ]) {
        const query = failingQuery(kind, cause)
        await flushPromises()
        const error = query.error.value!
        expect(error).toBeInstanceOf(ActionException)
        expect(query.isLoading.value).toBe(false)
        expect(createI18n({ lang: 'en' }).t(error.userMessage)).toBeTruthy()
        expect(createI18n({ lang: 'zh' }).t(error.userMessage)).toBeTruthy()
        if (cause === existing) expect(error).toBe(existing)
        else expect(error.cause).toBe(cause)
        await expect(untilLoaded(query)).rejects.toBe(error)
      }
    }
  )

  it.each(['ordinary', QueryMode.BackgroundRefresh, QueryMode.Snapshot] as const)(
    'preserves the configured failure summary in %s',
    async (kind) => {
      const cause = new Error('network failed')
      const summary = { en: 'Failed to load courses', zh: '加载课程失败' }
      const query = failingQuery(kind, cause, summary)
      await flushPromises()
      expect(query.error.value).toBeInstanceOf(ActionException)
      expect(query.error.value?.userMessage).toEqual(summary)
      expect(query.error.value?.cause).toBe(cause)
    }
  )

  it('does not publish ordinary query cancellation as a failure', async () => {
    const query = failingQuery('ordinary', new Cancelled('left page'))
    await flushPromises()
    expect(query.error.value).toBeNull()
  })
})

describe('ordinary query refreshing modes', () => {
  it('retains a complete background result and loading state during refresh or failure', async () => {
    const pending = deferred<string>()
    const queryFn = vi
      .fn()
      .mockResolvedValueOnce('original')
      .mockImplementationOnce(() => pending.promise)
    const query = withSetup(() =>
      useQuery({
        queryFn,
        mode: QueryMode.BackgroundRefresh
      })
    )
    await flushPromises()
    query.refetch()
    expect(query.data.value).toBe('original')
    expect(query.isLoading.value).toBe(false)
    pending.reject(new Error('offline'))
    await flushPromises()
    expect(query.data.value).toBe('original')
    expect(query.isLoading.value).toBe(false)
    expect(query.error.value?.cause).toEqual(new Error('offline'))
  })

  it('ignores progress reported directly after a snapshot succeeds', async () => {
    let reporter!: QueryContext['reporter']
    const query = setup(client(), () =>
      useQuery({
        queryKey: ['snapshot'],
        mode: QueryMode.Snapshot,
        queryFn: async (ctx) => {
          reporter = ctx.reporter
          reporter.report(1)
          return 'complete'
        }
      })
    )
    await flushPromises()
    expect(query.data.value).toBe('complete')
    expect(query.progress.value.percentage).toBe(1)

    reporter.report(0.25)
    expect(query.progress.value.percentage).toBe(1)
  })

  it.each([null, false, 0, ''])('captures a successful snapshot including %s until explicit refetch', async (value) => {
    const input = ref(0)
    const contexts: QueryContext[] = []
    const queryFn = vi.fn(async (ctx: QueryContext) => {
      ctx.reporter.report(input.value)
      contexts.push(ctx)
      return value
    })
    const query = withSetup(() =>
      useQuery({
        queryFn,
        mode: QueryMode.Snapshot
      })
    )
    await flushPromises()
    input.value++
    await flushPromises()
    expect(queryFn).toHaveBeenCalledOnce()
    expect(query.data.value).toBe(value)
    expect(contexts[0].signal.aborted).toBe(false)
    query.refetch()
    expect(query.isLoading.value).toBe(true)
    expect(query.data.value).toBeNull()
    await flushPromises()
    expect(queryFn).toHaveBeenCalledTimes(2)
    expect(query.data.value).toBe(value)
  })
})

describe('ordinary query identity and read lifecycle', () => {
  it.each(['legacy', QueryMode.BackgroundRefresh, QueryMode.BlockingRefresh, QueryMode.Snapshot] as const)(
    'clears data and errors on key changes without adding a cache in %s mode',
    async (mode) => {
      const id = ref('A')
      const pending = deferred<string>()
      const queryFn = vi
        .fn()
        .mockResolvedValueOnce('A')
        .mockImplementationOnce(() => pending.promise)
        .mockResolvedValueOnce('A again')
      const query = withSetup(() =>
        useQuery({
          queryFn,
          mode,
          queryKey: () => [id.value]
        })
      )
      await flushPromises()
      id.value = 'B'
      expect(query.isLoading.value).toBe(true)
      expect(query.data.value).toBeNull()
      expect(query.error.value).toBeNull()
      pending.reject(new Error('B unavailable'))
      await flushPromises()
      expect(query.data.value).toBeNull()
      expect(query.error.value?.cause).toEqual(new Error('B unavailable'))
      id.value = 'A'
      expect(query.error.value).toBeNull()
      expect(query.isLoading.value).toBe(true)
      await flushPromises()
      expect(query.data.value).toBe('A again')
      expect(queryFn).toHaveBeenCalledTimes(3)
    }
  )

  it('compares keys by value and ignores late responses from previous identities', async () => {
    const key = ref({ id: 'A', page: 1 })
    const first = deferred<string>()
    const queryFn = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValueOnce('B')
    const query = withSetup(() =>
      useQuery({
        queryFn,
        queryKey: () => [key.value]
      })
    )
    key.value = { page: 1, id: 'A' }
    await flushPromises()
    expect(queryFn).toHaveBeenCalledOnce()
    key.value = { page: 1, id: 'B' }
    await flushPromises()
    expect(query.data.value).toBe('B')
    first.resolve('late A')
    await flushPromises()
    expect(query.data.value).toBe('B')
  })

  it.each(['legacy', QueryMode.BackgroundRefresh, QueryMode.BlockingRefresh, QueryMode.Snapshot] as const)(
    'ignores asynchronous refetch after unmount in %s mode',
    async (mode) => {
      const input = ref(0)
      const signals: AbortSignal[] = []
      const queryFn = vi.fn(async (ctx: QueryContext) => {
        signals.push(ctx.signal)
        return input.value
      })
      const query = setup(client(), () =>
        useQuery({
          queryFn,
          mode,
          queryKey: () => [input.value]
        })
      )
      const app = apps.pop()!
      await flushPromises()
      query.refetch()
      await flushPromises()
      expect(queryFn).toHaveBeenCalledTimes(2)
      const save = deferred<void>()
      const afterSave = save.promise.then(() => query.refetch())
      app.unmount()
      expect(signals.at(-1)!.aborted).toBe(true)
      save.resolve()
      await afterSave
      await flushPromises()
      expect(queryFn).toHaveBeenCalledTimes(2)
      input.value++
      await flushPromises()
      expect(queryFn).toHaveBeenCalledTimes(2)
      expect(query.data.value).toBe(0)
    }
  )

  it('ignores refetch after unmount when aborting the query changes its key', async () => {
    const key = ref('A')
    const queryFn = vi.fn(async (ctx: QueryContext) => {
      ctx.signal.addEventListener('abort', () => (key.value = 'B'), { once: true })
      return key.value
    })
    const query = setup(client(), () => useQuery({ queryKey: () => [key.value], queryFn }))
    await flushPromises()
    expect(query.data.value).toBe('A')

    apps.pop()!.unmount()
    expect(key.value).toBe('B')
    query.refetch()
    await flushPromises()
    expect(queryFn).toHaveBeenCalledOnce()
  })

  it('tracks dependency recovery after a failed explicit snapshot read and disposes its watcher', async () => {
    const input = ref(0)
    const contexts: QueryContext[] = []
    const queryFn = vi.fn(async (ctx: QueryContext) => {
      const value = input.value
      contexts.push(ctx)
      if (value === 1) throw new Error('read failed')
      return value
    })
    const query = setup(client(), () =>
      useQuery({
        queryFn,
        mode: QueryMode.Snapshot
      })
    )
    const app = apps.pop()!
    await flushPromises()
    input.value = 1
    await flushPromises()
    expect(query.data.value).toBe(0)
    query.refetch()
    await flushPromises()
    expect(query.error.value?.cause).toEqual(new Error('read failed'))
    input.value = 2
    await flushPromises()
    expect(query.data.value).toBe(2)
    expect(query.error.value).toBeNull()
    expect(contexts.map((ctx) => ctx.source)).toEqual(['auto', 'refetch', 'auto'])
    const signal = contexts.at(-1)!.signal
    expect(signal.aborted).toBe(false)
    query.refetch()
    await flushPromises()
    const activeSignal = contexts.at(-1)!.signal
    const calls = queryFn.mock.calls.length
    app.unmount()
    expect(activeSignal.aborted).toBe(true)
    query.refetch()
    input.value++
    await flushPromises()
    expect(queryFn).toHaveBeenCalledTimes(calls)
  })
})

describe('explicit query dependencies', () => {
  it.each(['legacy', QueryMode.BackgroundRefresh, QueryMode.BlockingRefresh, QueryMode.Snapshot] as const)(
    'uses only the explicit key for ordinary reactive inputs in %s mode',
    async (mode) => {
      const identity = ref('A')
      const incidental = ref(0)
      const queryFn = vi.fn(async () => `${identity.value}:${incidental.value}`)
      const query = setup(client(), () => useQuery({ queryKey: () => [identity.value], queryFn, mode }))
      await flushPromises()
      incidental.value = 1
      await flushPromises()
      expect(query.data.value).toBe('A:0')
      expect(queryFn).toHaveBeenCalledTimes(1)
      identity.value = 'B'
      expect(state(query)).toEqual({ data: null, error: null, loading: true })
      await flushPromises()
      expect(query.data.value).toBe('B:1')
      expect(queryFn).toHaveBeenCalledTimes(2)
    }
  )

  it('registers a composed dependency after await even with an explicit parent key', async () => {
    const input = ref(0)
    const incidental = ref('initial')
    const [child, parent] = setup(client(), () => {
      const child = useQuery({ queryFn: async () => input.value })
      const parent = useQuery({
        queryKey: ['parent'],
        mode: QueryMode.BackgroundRefresh,
        queryFn: async (ctx) => {
          const prefix = incidental.value
          await Promise.resolve()
          return `${prefix}:${await composeQuery(ctx, child)}`
        }
      })
      return [child, parent]
    })
    await flushPromises()
    expect(parent.data.value).toBe('initial:0')
    incidental.value = 'updated'
    await flushPromises()
    expect(parent.data.value).toBe('initial:0')
    input.value = 1
    await flushPromises()
    expect(child.data.value).toBe(1)
    expect(parent.data.value).toBe('updated:1')
    const app = apps.pop()!
    app.unmount()
    input.value = 2
    await flushPromises()
    expect(parent.data.value).toBe('updated:1')
  })

  it('restarts when refreshing a sibling changes an already registered child during composition', async () => {
    const input = ref(1)
    const first = createResolvedQueryRet(input)
    const second = { ...createResolvedQueryRet(() => input.value * 2), refetch: () => input.value++ }
    const parent = setup(client(), () =>
      useQuery({
        queryKey: ['parent'],
        mode: QueryMode.BlockingRefresh,
        queryFn: (ctx) => Promise.all([composeQuery(ctx, first), composeQuery(ctx, second)])
      })
    )
    await flushPromises()
    expect(parent.data.value).toEqual([1, 2])
    parent.refetch()
    await flushPromises()
    expect(state(parent)).toEqual({ data: [2, 4], error: null, loading: false })
  })

  it('forwards refetch to the composed query instance', async () => {
    const child = {
      ...createResolvedQueryRet(() => 1),
      data: ref(1),
      refetch() {
        this.data.value++
      }
    }
    const parent = setup(client(), () => useQuery({ queryFn: (ctx) => composeQuery(ctx, child) }))
    await flushPromises()
    parent.refetch()
    await flushPromises()
    expect(parent.data.value).toBe(2)
  })

  it('refetches a repeated composed dependency once per explicit read', async () => {
    const queryFn = vi.fn(async () => 1)
    const [child, parent] = setup(client(), () => {
      const child = useQuery({ queryFn })
      const parent = useQuery({
        queryKey: ['parent'],
        queryFn: async (ctx) => Promise.all([composeQuery(ctx, child), composeQuery(ctx, child)])
      })
      return [child, parent]
    })
    await flushPromises()
    expect(parent.data.value).toEqual([1, 1])
    const refetch = vi.spyOn(child, 'refetch')
    parent.refetch()
    await flushPromises()
    expect(parent.data.value).toEqual([1, 1])
    expect(refetch).toHaveBeenCalledTimes(1)
    expect(queryFn).toHaveBeenCalledTimes(2)
  })

  it('refetches both children of a sequential composition', async () => {
    let firstReads = 0
    let secondReads = 0
    const parent = setup(client(), () => {
      const first = useQuery({ queryKey: ['first'], queryFn: async () => ++firstReads })
      const second = useQuery({ queryKey: ['second'], queryFn: async () => ++secondReads })
      return useQuery({
        queryKey: ['parent'],
        queryFn: async (ctx) => [await composeQuery(ctx, first), await composeQuery(ctx, second)]
      })
    })
    await flushPromises()
    expect(parent.data.value).toEqual([1, 1])

    parent.refetch()
    await flushPromises()
    expect(parent.data.value).toEqual([2, 2])
  })

  it('keeps keyed child reads out of the implicit parent dependencies during refetch', async () => {
    const incidental = ref(0)
    const { parent, parentFn } = setup(client(), () => {
      const child = useQuery({
        queryKey: ['child'],
        mode: QueryMode.BackgroundRefresh,
        queryFn: async () => incidental.value
      })
      const parentFn = vi.fn((ctx: QueryContext) => composeQuery(ctx, child))
      return { parent: useQuery({ queryFn: parentFn }), parentFn }
    })
    await flushPromises()
    parent.refetch()
    await flushPromises()
    expect(parent.data.value).toBe(0)
    const reads = parentFn.mock.calls.length

    incidental.value++
    await flushPromises()
    expect(parentFn).toHaveBeenCalledTimes(reads)
  })

  it('keeps parent cleanup reads out of the child dependencies', async () => {
    const input = ref(0)
    const cleanupOnly = ref(0)
    const childFn = vi.fn(async () => input.value)
    const cleanup = vi.fn(() => cleanupOnly.value)
    const parent = setup(client(), () => {
      const child = useQuery({ queryFn: childFn })
      return useQuery({
        queryKey: ['parent'],
        queryFn: (ctx) => {
          ctx.signal.addEventListener('abort', cleanup, { once: true })
          return composeQuery(ctx, child)
        }
      })
    })
    await flushPromises()
    input.value++
    await flushPromises()
    expect(parent.data.value).toBe(1)
    expect(childFn).toHaveBeenCalledTimes(2)
    expect(cleanup).toHaveBeenCalled()

    cleanupOnly.value++
    await flushPromises()
    expect(childFn).toHaveBeenCalledTimes(2)
  })

  it('keeps registered dependencies able to recover a failed composition', async () => {
    const input = ref(0)
    const parent = setup(client(), () => {
      const child = useQuery({
        queryFn: async () => {
          if (input.value === 0) throw new Error('failed child')
          return input.value
        }
      })
      return useQuery({ queryKey: ['parent'], queryFn: async (ctx) => composeQuery(ctx, child) })
    })
    await flushPromises()
    expect(parent.error.value).not.toBeNull()
    input.value = 1
    await flushPromises()
    expect(state(parent)).toEqual({ data: 1, error: null, loading: false })
  })

  it('freezes snapshot composition and its progress until an explicit new read', async () => {
    const input = ref(0)
    const contexts: QueryContext[] = []
    const [child, parent] = setup(client(), () => {
      const child = useQuery({
        queryFn: async (ctx) => {
          contexts.push(ctx)
          return input.value
        }
      })
      const parent = useQuery({
        queryKey: ['parent'],
        mode: QueryMode.Snapshot,
        queryFn: async (ctx) => composeQuery(ctx, child)
      })
      return [child, parent]
    })
    await flushPromises()
    const progress = parent.progress.value
    contexts.at(-1)!.reporter.report(0.5)
    input.value = 1
    await flushPromises()
    expect(child.data.value).toBe(1)
    expect(parent.data.value).toBe(0)
    expect(parent.progress.value).toEqual(progress)
    parent.refetch()
    expect(state(parent)).toEqual({ data: null, error: null, loading: true })
    await flushPromises()
    expect(parent.data.value).toBe(1)
  })
})

describe('cached query refreshing modes', () => {
  it('blocks invalidated optimistic data until the refresh succeeds and clears failed results', async () => {
    const queryClient = client()
    queryClient.setQueryData(['blocking'], 'original')
    const pending = deferred<string>()
    const query = setup(queryClient, () =>
      useQueryWithCache({
        queryKey: ['blocking'],
        staleTime: Infinity,
        mode: QueryMode.BlockingRefresh,
        queryFn: () => pending.promise
      })
    )
    const cache = setup(queryClient, useQueryCache)
    cache.invalidateWithOptimisticValue(['blocking'], 'optimistic')
    expect(query.isLoading.value).toBe(true)
    expect(query.data.value).toBeNull()
    await flushPromises()
    pending.reject(new Error('refresh failed'))
    await flushPromises()
    expect(query.isLoading.value).toBe(false)
    expect(query.data.value).toBeNull()
    expect(query.error.value?.cause).toEqual(new Error('refresh failed'))
  })

  it('keeps a cached blocking refresh loading while offline', async () => {
    const queryClient = client()
    queryClient.setQueryData(['blocking-offline'], 'original')
    const pending = deferred<string>()
    const query = setup(queryClient, () =>
      useQueryWithCache({
        queryKey: ['blocking-offline'],
        staleTime: Infinity,
        mode: QueryMode.BlockingRefresh,
        queryFn: () => pending.promise
      })
    )
    onlineManager.setOnline(false)
    query.refetch()
    await flushPromises()
    expect(query.isLoading.value).toBe(true)
    expect(query.data.value).toBeNull()
    onlineManager.setOnline(true)
    pending.resolve('new')
    await flushPromises()
    expect(query.data.value).toBe('new')
  })

  it('keeps a published blocking result visible when its freshness interval expires', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const queryClient = client()
    const queryFn = vi.fn(async () => 'loaded')
    const query = setup(queryClient, () =>
      useQueryWithCache({
        queryKey: ['blocking-expiry'],
        mode: QueryMode.BlockingRefresh,
        staleTime: 10,
        queryFn
      })
    )
    await flushPromises()
    expect(query.data.value).toBe('loaded')
    await vi.advanceTimersByTimeAsync(20)
    expect(query.data.value).toBe('loaded')
    expect(query.isLoading.value).toBe(false)
    expect(queryFn).toHaveBeenCalledOnce()
  })

  it('switches blocking identities without publishing a late old response and unsubscribes on unmount', async () => {
    const queryClient = client()
    const id = ref('A')
    const first = deferred<string>()
    const query = setup(queryClient, () =>
      useQueryWithCache({
        queryKey: () => ['blocking-key', id.value],
        mode: QueryMode.BlockingRefresh,
        queryFn: () => (id.value === 'A' ? first.promise : Promise.resolve('B'))
      })
    )
    const app = apps.pop()!
    id.value = 'B'
    await flushPromises()
    expect(query.data.value).toBe('B')
    first.resolve('late A')
    await flushPromises()
    expect(query.data.value).toBe('B')
    app.unmount()
    queryClient.setQueryData(['blocking-key', 'B'], 'after unmount')
    expect(query.data.value).toBe('B')
  })

  it('takes valid cached data while another consumer refreshes it', async () => {
    const queryClient = client()
    queryClient.setQueryData(['fresh-refresh'], 'cached')
    const pending = deferred<string>()
    const queryFn = vi.fn(() => pending.promise)
    const backgroundRefresh = setup(queryClient, () =>
      useQueryWithCache({ queryKey: ['fresh-refresh'], queryFn, staleTime: Infinity })
    )
    backgroundRefresh.refetch()
    const snapshot = setup(queryClient, () =>
      useQueryWithCache({ queryKey: ['fresh-refresh'], queryFn, staleTime: Infinity, mode: QueryMode.Snapshot })
    )
    expect(state(snapshot)).toEqual({ data: 'cached', error: null, loading: false })
    pending.resolve('updated')
    await flushPromises()
    expect(backgroundRefresh.data.value).toBe('updated')
    expect(snapshot.data.value).toBe('cached')
    expect(queryFn).toHaveBeenCalledOnce()
  })

  it('defaults to backgroundRefresh while revalidating expired data, including on failure', async () => {
    const queryClient = client()
    queryClient.setQueryData(['default'], 'old')
    const pending = deferred<string>()
    const query = setup(queryClient, () =>
      useQueryWithCache({ queryKey: ['default'], queryFn: () => pending.promise, staleTime: 0 })
    )
    expect(state(query)).toEqual({ data: 'old', error: null, loading: false })
    const error = new Error('refresh failed')
    pending.reject(error)
    await flushPromises()
    expect(state(query)).toMatchObject({ data: 'old', error: { cause: error }, loading: false })
  })

  it('blocks an explicit snapshot refetch while offline without affecting backgroundRefresh data', async () => {
    const queryClient = client()
    queryClient.setQueryData(['offline-refetch'], 'old')
    const [snapshot, backgroundRefresh] = setup(queryClient, () =>
      ([QueryMode.Snapshot, QueryMode.BackgroundRefresh] as const).map((mode) =>
        useQueryWithCache({ queryKey: ['offline-refetch'], queryFn: async () => 'new', staleTime: Infinity, mode })
      )
    )
    onlineManager.setOnline(false)
    snapshot.refetch()
    expect(state(snapshot)).toEqual({ data: null, error: null, loading: true })
    expect(state(backgroundRefresh)).toEqual({ data: 'old', error: null, loading: false })
    onlineManager.setOnline(true)
    await flushPromises()
    expect(state(snapshot)).toEqual({ data: 'new', error: null, loading: false })
    expect(backgroundRefresh.data.value).toBe('new')
    queryClient.removeQueries({ queryKey: ['offline-refetch'] })
    queryClient.setQueryData(['offline-refetch'], 'replacement')
    expect(snapshot.data.value).toBe('new')
  })

  it('keeps backgroundRefresh compatible and isolates snapshots on the same key', async () => {
    const queryClient = client()
    queryClient.setQueryData(['shared'], 'cached')
    let pending = deferred<string>()
    const queryFn = () => pending.promise
    const queries = setup(queryClient, () =>
      Object.fromEntries(
        ([QueryMode.BackgroundRefresh, QueryMode.Snapshot] as const).map((mode) => [
          mode,
          useQueryWithCache({ staleTime: Infinity, queryKey: ['shared'], queryFn, mode })
        ])
      )
    )
    expect(state(queries.snapshot)).toEqual({ data: 'cached', error: null, loading: false })
    const refresh = queryClient.invalidateQueries({ queryKey: ['shared'] })
    await vi.waitFor(() => expect(queryClient.isFetching({ queryKey: ['shared'] })).toBe(1))
    expect(state(queries.backgroundRefresh)).toEqual({ data: 'cached', error: null, loading: false })
    expect(state(queries.snapshot)).toEqual({ data: 'cached', error: null, loading: false })
    pending.resolve('new')
    await refresh
    expect(queries.backgroundRefresh.data.value).toBe('new')
    expect(queries.snapshot.data.value).toBe('cached')

    pending = deferred<string>()
    const failedRefresh = queryClient.invalidateQueries({ queryKey: ['shared'] })
    await vi.waitFor(() => expect(queryClient.isFetching({ queryKey: ['shared'] })).toBe(1))
    const error = new Error('offline')
    pending.reject(error)
    await failedRefresh
    expect(state(queries.backgroundRefresh)).toMatchObject({ data: 'new', error: { cause: error }, loading: false })
    expect(state(queries.snapshot)).toEqual({ data: 'cached', error: null, loading: false })
    queryClient.setQueryData(['shared'], 'direct update')
    expect(queries.backgroundRefresh.data.value).toBe('direct update')
    expect(queries.snapshot.data.value).toBe('cached')
    await queryClient.invalidateQueries({ queryKey: ['shared'], refetchType: 'none' })
    expect(queries.snapshot.data.value).toBe('cached')
  })

  it('loads cold, fresh, expired and invalidated caches in snapshot mode', async () => {
    for (const cacheState of ['cold', 'fresh', 'expired', 'invalidated']) {
      const queryClient = client()
      const queryKey = [cacheState]
      if (cacheState !== 'cold')
        queryClient.setQueryData(queryKey, 'old', { updatedAt: cacheState === 'expired' ? 1 : Date.now() })
      if (cacheState === 'invalidated') await queryClient.invalidateQueries({ queryKey })
      const pending = deferred<string>()
      const queryFn = vi.fn(() => pending.promise)
      const query = setup(queryClient, () =>
        useQueryWithCache({ queryKey, queryFn, mode: QueryMode.Snapshot, staleTime: 10000 })
      )
      if (cacheState === 'fresh') {
        expect(state(query)).toEqual({ data: 'old', error: null, loading: false })
        expect(queryFn).not.toHaveBeenCalled()
      } else {
        expect(state(query)).toEqual({ data: null, error: null, loading: true })
        pending.resolve('valid')
        await flushPromises()
        expect(state(query)).toEqual({ data: 'valid', error: null, loading: false })
      }
    }
  })

  it.each([null, false, [], 0, ''])('captures successful %j even with staleTime zero', async (value) => {
    const queryClient = client()
    const query = setup(queryClient, () =>
      useQueryWithCache({ queryKey: ['empty'], queryFn: async () => value, mode: QueryMode.Snapshot, staleTime: 0 })
    )
    await flushPromises()
    expect(state(query)).toEqual({ data: value, error: null, loading: false })
    queryClient.setQueryData(['empty'], 'other')
    expect(query.data.value).toEqual(value)
  })

  it('clears the snapshot during explicit refetch and retries failed reads', async () => {
    const queryClient = client()
    queryClient.setQueryData(['retry'], 'old')
    let pending = deferred<string>()
    const query = setup(queryClient, () =>
      useQueryWithCache({
        staleTime: Infinity,
        queryKey: ['retry'],
        queryFn: () => pending.promise,
        mode: QueryMode.Snapshot
      })
    )
    query.refetch()
    expect(state(query)).toEqual({ data: null, error: null, loading: true })
    const error = new Error('failed')
    pending.reject(error)
    await flushPromises()
    const failure = query.error.value
    expect(state(query)).toMatchObject({ data: null, error: { cause: error }, loading: false })
    await expect(untilLoaded(query)).rejects.toBe(failure)
    pending = deferred<string>()
    query.refetch()
    expect(state(query)).toEqual({ data: null, error: null, loading: true })
    pending.resolve('recovered')
    await expect(untilLoaded(query)).resolves.toBe('recovered')
    queryClient.setQueryData(['retry'], 'updated')
    expect(query.data.value).toBe('recovered')
  })

  it('resets snapshot on key changes, ignores late results and can revisit a previous key', async () => {
    const queryClient = client()
    const key = ref('a')
    const a = deferred<string>(),
      b = deferred<string>()
    const query = setup(queryClient, () =>
      useQueryWithCache({
        staleTime: Infinity,
        queryKey: () => [key.value],
        queryFn: () => (key.value === 'a' ? a.promise : b.promise),
        mode: QueryMode.Snapshot
      })
    )
    key.value = 'b'
    expect(state(query)).toEqual({ data: null, error: null, loading: true })
    await nextTick()
    a.resolve('late a')
    b.resolve('b')
    await flushPromises()
    expect(query.data.value).toBe('b')
    queryClient.setQueryData(['a'], 'fresh a')
    key.value = 'a'
    expect(query.data.value).toBe('fresh a')
    await nextTick()
    expect(query.data.value).toBe('fresh a')
  })

  it('waits for a paused snapshot read', async () => {
    const queryClient = client()
    queryClient.setQueryData(['paused'], 'old')
    await queryClient.invalidateQueries({ queryKey: ['paused'] })
    onlineManager.setOnline(false)
    const queryFn = vi.fn(async () => 'online')
    const query = setup(queryClient, () =>
      useQueryWithCache({ staleTime: Infinity, queryKey: ['paused'], queryFn, mode: QueryMode.Snapshot })
    )
    expect(state(query)).toEqual({ data: null, error: null, loading: true })
    expect(queryFn).not.toHaveBeenCalled()
    onlineManager.setOnline(true)
    await flushPromises()
    expect(state(query)).toEqual({ data: 'online', error: null, loading: false })
  })

  it('does not accept canceled stale data as a required result and permits retry', async () => {
    const queryClient = client()
    queryClient.setQueryData(['cancel'], 'old')
    const pending = deferred<string>()
    const query = setup(queryClient, () =>
      useQueryWithCache({
        queryKey: ['cancel'],
        queryFn: () => pending.promise,
        mode: QueryMode.Snapshot,
        staleTime: 0
      })
    )
    await queryClient.cancelQueries({ queryKey: ['cancel'] })
    expect(state(query)).toEqual({ data: null, error: null, loading: true })
    pending.resolve('retried')
    query.refetch()
    await flushPromises()
    expect(query.data.value).toBe('retried')
  })

  it('captures the replacement request when invalidation cancels its initial read', async () => {
    const queryClient = client()
    queryClient.setQueryData(['replacement'], 'stale')
    const previous = deferred<string>()
    const replacement = deferred<string>()
    const queryFn = vi.fn().mockReturnValueOnce(previous.promise).mockReturnValue(replacement.promise)
    const { query, cache } = setup(queryClient, () => ({
      query: useQueryWithCache({ queryKey: ['replacement'], queryFn, mode: QueryMode.Snapshot, staleTime: 0 }),
      cache: useQueryCache()
    }))
    const refreshing = cache.invalidate(['replacement'])
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2))
    previous.resolve('old response')
    await flushPromises()
    expect(state(query)).toEqual({ data: null, error: null, loading: true })
    replacement.resolve('current')
    await refreshing
    await expect(untilLoaded(query)).resolves.toBe('current')
  })

  it('keeps the shared request running when only the snapshot consumer unmounts', async () => {
    const queryClient = client()
    const pending = deferred<string>()
    let signal!: AbortSignal
    const queryFn = vi.fn((s: AbortSignal) => {
      signal = s
      return pending.promise
    })
    const backgroundRefresh = setup(queryClient, () => useQueryWithCache({ queryKey: ['shared-unmount'], queryFn }))
    const snapshot = setup(queryClient, () =>
      useQueryWithCache({ queryKey: ['shared-unmount'], queryFn, mode: QueryMode.Snapshot })
    )
    apps.pop()!.unmount()
    expect(signal.aborted).toBe(false)
    pending.resolve('shared result')
    await flushPromises()
    expect(backgroundRefresh.data.value).toBe('shared result')
    expect(snapshot.isLoading.value).toBe(true)
    expect(queryFn).toHaveBeenCalledOnce()
  })

  it('waits again if explicit refetch interleaves with untilLoaded readiness', async () => {
    const queryClient = client()
    queryClient.setQueryData(['race'], 'old')
    const pending = deferred<string>()
    const query = setup(queryClient, () =>
      useQueryWithCache({
        staleTime: Infinity,
        queryKey: ['race'],
        queryFn: () => pending.promise,
        mode: QueryMode.Snapshot
      })
    )
    let completed = false
    const read = untilLoaded(query).then((value) => {
      completed = true
      return value
    })
    query.refetch()
    await flushPromises()
    expect(completed).toBe(false)
    pending.resolve('current')
    await expect(read).resolves.toBe('current')
  })

  it('aborts waiting reads and releases its subscription on unmount', async () => {
    const queryClient = client()
    const pending = deferred<string>()
    let signal!: AbortSignal
    const query = setup(queryClient, () =>
      useQueryWithCache({
        staleTime: Infinity,
        queryKey: ['unmount'],
        queryFn: (s) => {
          signal = s
          return pending.promise
        },
        mode: QueryMode.Snapshot
      })
    )
    const ctrl = new AbortController()
    const read = untilLoaded(query, ctrl.signal)
    const reason = new Error('aborted')
    ctrl.abort(reason)
    await expect(read).rejects.toBe(reason)
    apps.pop()!.unmount()
    expect(signal.aborted).toBe(true)
    queryClient.setQueryData(['unmount'], 'after unmount')
    expect(query.isLoading.value).toBe(true)
  })

  it.each([QueryMode.BackgroundRefresh, QueryMode.Snapshot] as const)(
    'composes observable %s results',
    async (mode) => {
      const queryClient = client()
      queryClient.setQueryData(['composed'], 'old')
      const [query, composed] = setup(queryClient, () => {
        const query = useQueryWithCache({
          staleTime: Infinity,
          queryKey: ['composed'],
          queryFn: async () => 'fetched',
          mode
        })
        const composed = useQuery({
          queryFn: (ctx) => composeQuery(ctx, query)
        })
        return [query, composed] as const
      })
      await flushPromises()
      queryClient.setQueryData(['composed'], 'updated')
      await flushPromises()
      expect(composed.data.value).toBe(mode === QueryMode.Snapshot ? 'old' : 'updated')
      composed.refetch()
      await flushPromises()
      expect(query.data.value).toBe('fetched')
      expect(composed.data.value).toBe('fetched')
    }
  )
})

describe('cache writes', () => {
  it('creates and invalidates only the exact entry without canceling a child query', async () => {
    const queryClient = client()
    queryClient.setQueryData(['item', 'child'], 'old child')
    const pending = deferred<string>()
    const childRead = queryClient.fetchQuery({
      queryKey: ['item', 'child'],
      queryFn: () => pending.promise,
      staleTime: 0
    })
    const cache = setup(queryClient, () => useQueryCache())
    await cache.invalidateWithOptimisticValue(['item'], 'saved')
    expect(queryClient.getQueryData(['item'])).toBe('saved')
    expect(queryClient.getQueryState(['item'])?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(['item', 'child'])?.isInvalidated).toBe(false)
    pending.resolve('new child')
    await expect(childRead).resolves.toBe('new child')
  })

  it('updates matching existing results immediately and revalidates them without creating missing lists', async () => {
    const queryClient = client()
    queryClient.setQueryData(['list', 'a'], [1])
    queryClient.setQueryData(['list', 'b'], [2])
    queryClient.setQueryData(['other'], [9])
    queryClient.setQueryData(['list', 'null'], null)
    queryClient.getQueryCache().build(queryClient, { queryKey: ['list', 'empty'] })
    const pending = deferred<number[]>()
    const oldRead = queryClient
      .fetchQuery({ queryKey: ['list', 'a'], queryFn: () => pending.promise, staleTime: 0 })
      .catch(() => null)
    const cache = setup(queryClient, () => useQueryCache())
    const updater = vi.fn((values: number[]) => [...values, 3])
    const writing = cache.invalidateMatchingWithOptimisticUpdater(['list'], updater)
    expect(queryClient.getQueryData(['list', 'a'])).toEqual([1, 3])
    expect(queryClient.getQueryData(['list', 'b'])).toEqual([2, 3])
    expect(queryClient.getQueryState(['list', 'a'])?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(['list', 'b'])?.isInvalidated).toBe(true)
    expect(queryClient.getQueryData(['list', 'empty'])).toBeUndefined()
    expect(queryClient.getQueryData(['list', 'null'])).toBeNull()
    expect(queryClient.getQueryData(['list'])).toBeUndefined()
    expect(queryClient.getQueryData(['other'])).toEqual([9])
    expect(updater).toHaveBeenCalledTimes(2)
    await writing
    pending.resolve([0])
    await oldRead
    expect(queryClient.getQueryData(['list', 'a'])).toEqual([1, 3])
  })

  it('keeps a confirmed write when an earlier GET completes late', async () => {
    const queryClient = client()
    const pending = deferred<string>()
    const oldRead = queryClient.fetchQuery({ queryKey: ['item'], queryFn: () => pending.promise }).catch(() => null)
    const cache = setup(queryClient, () => useQueryCache())
    await cache.invalidateWithOptimisticValue(['item'], 'saved')
    pending.resolve('old')
    await oldRead
    await flushPromises()
    expect(queryClient.getQueryData(['item'])).toBe('saved')
    expect(queryClient.getQueryState(['item'])?.isInvalidated).toBe(true)
  })

  it('marks invalidation before a newly mounted snapshot can capture the old list', async () => {
    const queryClient = client()
    queryClient.setQueryData(['list'], 'old')
    const pending = deferred<string>()
    const queryFn = vi.fn(() => pending.promise)
    const { backgroundRefresh, cache } = setup(queryClient, () => ({
      backgroundRefresh: useQueryWithCache({ queryKey: ['list'], queryFn, staleTime: Infinity }),
      cache: useQueryCache()
    }))
    const refresh = cache.invalidate(['list'])
    const snapshot = setup(queryClient, () =>
      useQueryWithCache({ queryKey: ['list'], queryFn, staleTime: Infinity, mode: QueryMode.Snapshot })
    )
    expect(backgroundRefresh.data.value).toBe('old')
    expect(snapshot.isLoading.value).toBe(true)
    expect(snapshot.data.value).toBeNull()
    pending.resolve('new')
    await refresh
    await expect(untilLoaded(snapshot)).resolves.toBe('new')
    expect(backgroundRefresh.data.value).toBe('new')
    expect(queryFn).toHaveBeenCalledOnce()
  })
})

describe('useInfiniteQueryWithCache', () => {
  type Page = { token: string | null; version: number; nextPageToken: string | null }

  it('loads pages by token and ignores next-page requests while fetching', async () => {
    const pending = deferred<Page>()
    const signals: AbortSignal[] = []
    const queryFn = vi.fn(async (pageToken: string | null, signal: AbortSignal) => {
      signals.push(signal)
      if (pageToken == null) return { token: null, version: 1, nextPageToken: 'p2' }
      return pending.promise
    })
    const query = setup(client(), () =>
      useInfiniteQueryWithCache({
        queryKey: ['pages'],
        queryFn,
        getNextPageToken: (page: Page) => page.nextPageToken
      })
    )
    await flushPromises()
    expect(query.data.value).toEqual([{ token: null, version: 1, nextPageToken: 'p2' }])
    expect(query.hasNextPage.value).toBe(true)

    query.fetchNextPage()
    await vi.waitFor(() => expect(query.isFetchingNextPage.value).toBe(true))
    query.fetchNextPage()
    pending.resolve({ token: 'p2', version: 1, nextPageToken: null })
    await flushPromises()
    expect(query.data.value?.map((page) => page.token)).toEqual([null, 'p2'])
    expect(query.hasNextPage.value).toBe(false)
    expect(query.isFetchingNextPage.value).toBe(false)

    query.fetchNextPage()
    await flushPromises()
    expect(queryFn.mock.calls.map(([pageToken]) => pageToken)).toEqual([null, 'p2'])
    expect(signals.some((signal) => signal.aborted)).toBe(false)
  })

  it('refetches all loaded pages and retains them on failure', async () => {
    let version = 1
    let failure: Error | null = null
    const queryFn = vi.fn(async (pageToken: string | null) => {
      if (failure != null) throw failure
      return { token: pageToken, version, nextPageToken: pageToken == null ? 'p2' : null }
    })
    const summary = { en: 'Failed to load pages', zh: '加载分页失败' }
    const query = setup(client(), () =>
      useInfiniteQueryWithCache({
        queryKey: ['refetched-pages'],
        queryFn,
        getNextPageToken: (page: Page) => page.nextPageToken,
        failureSummaryMessage: summary
      })
    )
    await flushPromises()
    query.fetchNextPage()
    await flushPromises()
    const versions = () => query.data.value?.map((page) => [page.token, page.version])
    expect(versions()).toEqual([
      [null, 1],
      ['p2', 1]
    ])

    version = 2
    query.refetch()
    await flushPromises()
    expect(versions()).toEqual([
      [null, 2],
      ['p2', 2]
    ])
    expect(query.error.value).toBeNull()

    failure = new Error('refresh failed')
    query.refetch()
    await flushPromises()
    expect(versions()).toEqual([
      [null, 2],
      ['p2', 2]
    ])
    expect(query.error.value).toBeInstanceOf(ActionException)
    expect(query.error.value?.userMessage).toEqual(summary)
    expect(query.error.value?.cause).toBe(failure)
  })
})
