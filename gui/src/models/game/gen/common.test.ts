import { computed } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promiseForSignal } from '@/utils/disposable'
import * as exceptionUtils from '@/utils/exception'
import { Cancelled, DefaultException } from '@/utils/exception'
import { ProgressReporter } from '@/utils/progress'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { TaskErrorReason, TaskEventType, TaskStatus, TaskType, type TaskParams } from '@/apis/aigc'
import { setupAigcMock } from './aigc-mock'
import { majorityOf, Phase, Task, TaskException, TaskInaccessibleException } from './common'

const aigcMock = setupAigcMock()

const costumeParams = { settings: { name: 'test-costume' } as any, n: 1 } as TaskParams<TaskType.GenerateCostume>

describe('Task', () => {
  beforeEach(() => {
    aigcMock.reset()
  })

  it('start() should only create task (no subscription)', async () => {
    const task = new Task(TaskType.GenerateCostume)
    await task.start(costumeParams)

    expect(task.data).not.toBeNull()
    expect(aigcMock.tasks.size).toBe(1)
  })

  it('untilCompleted() should resolve when completed event received', async () => {
    const task = new Task(TaskType.GenerateCostume)
    await task.start(costumeParams)

    const result = await task.untilCompleted()
    expect(result).toBeTruthy()
    expect(task.data?.status).toBe(TaskStatus.Completed)
  })

  it('untilCompleted() should throw TaskException when failed event received', async () => {
    aigcMock.registerTaskHandler(TaskType.GenerateCostume, async function* () {
      yield {
        type: TaskEventType.Failed,
        data: {
          error: {
            reason: TaskErrorReason.Timeout,
            message: 'timeout'
          }
        }
      }
    })

    const task = new Task(TaskType.GenerateCostume)
    await task.start(costumeParams)

    await expect(task.untilCompleted()).rejects.toBeInstanceOf(TaskException)

    try {
      await task.untilCompleted()
    } catch (e) {
      const te = e as TaskException
      expect(te.reason).toBe(TaskErrorReason.Timeout)
      expect(te.userMessage?.en).toBeTruthy()
    }
  })

  it('untilCompleted() should throw Cancelled when cancelled event received', async () => {
    const task = new Task(TaskType.GenerateCostume)
    await task.start(costumeParams)
    await task.tryCancel()

    await expect(task.untilCompleted()).rejects.toBeInstanceOf(Cancelled)
  })

  it('untilCompleted() should reject before subscribing if disposed', async () => {
    const task = new Task(TaskType.GenerateCostume)
    await task.start(costumeParams)
    task.dispose()

    await expect(task.untilCompleted()).rejects.toBe(task.getSignal().reason)
    expect(aigcMock.subscribeTaskEvents).not.toHaveBeenCalled()
  })

  it('untilCompleted() should reject on disposal without waiting for another event', async () => {
    const task = new Task(TaskType.GenerateCostume)
    await task.start(costumeParams)
    let resume!: () => void
    const paused = new Promise<void>((resolve) => {
      resume = resolve
    })
    vi.mocked(aigcMock.subscribeTaskEvents).mockImplementationOnce(async function* () {
      await paused
      yield { type: TaskEventType.Snapshot, data: task.data! }
    })

    const pending = task.untilCompleted()
    task.dispose()
    try {
      await expect(pending).rejects.toBe(task.getSignal().reason)
    } finally {
      resume()
    }
  })

  it('tryCancel() should not cancel when task is not started', async () => {
    const task = new Task(TaskType.GenerateCostume)
    await task.tryCancel()
    expect(aigcMock.tasks.size).toBe(0)
  })

  it('tryCancel() should cancel a running task', async () => {
    const task = new Task(TaskType.GenerateCostume)
    await task.start(costumeParams)
    const taskId = task.data!.id

    await task.tryCancel()
    const record = aigcMock.tasks.get(taskId)!
    expect(record.task.status).toBe(TaskStatus.Cancelled)

    await expect(task.untilCompleted()).rejects.toBeInstanceOf(Cancelled)
  })

  it('tryCancel() should not cancel an already terminal task', async () => {
    const task = new Task(TaskType.GenerateCostume)
    await task.start(costumeParams)
    await task.untilCompleted()

    expect(task.data?.status).toBe(TaskStatus.Completed)
    await task.tryCancel()
    expect(task.data?.status).toBe(TaskStatus.Completed)
  })

  it('untilCompleted() should resolve immediately if task already terminal', async () => {
    const task = new Task(TaskType.GenerateCostume)
    await task.start(costumeParams)
    await task.untilCompleted()
    expect(task.data?.status).toBe(TaskStatus.Completed)

    const result = await task.untilCompleted()
    expect(result).toBeTruthy()
  })

  describe('progress reporting', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.clearAllTimers()
      vi.useRealTimers()
    })

    it('stops reporting on disposal without overwriting the next phase run', async () => {
      const task = new Task(TaskType.GenerateCostume)
      await task.start(costumeParams)
      vi.mocked(aigcMock.subscribeTaskEvents).mockImplementationOnce(async function* (_id, signal) {
        yield { type: TaskEventType.Snapshot, data: task.data! }
        await promiseForSignal(signal!)
      })
      const phase = new Phase<unknown>({ en: 'generate costume', zh: '生成造型' })
      const pending = phase.run((reporter) => task.untilCompleted(reporter)).catch((error) => error)
      expect(vi.getTimerCount()).toBe(1)

      task.dispose()
      expect(await pending).toBe(task.getSignal().reason)
      expect(vi.getTimerCount()).toBe(0)

      let finish!: () => void
      const next = phase.run((reporter) => {
        reporter.report({ percentage: 0, desc: null, timeLeft: 1000 })
        return new Promise<void>((resolve) => {
          finish = resolve
        })
      })
      try {
        await vi.advanceTimersByTimeAsync(1000)
        expect(phase.state).toMatchObject({ status: 'running', timeLeft: 1000 })
      } finally {
        finish()
        await next
      }
    })

    it.each(['completion', 'stream failure'])('cleans up the timer immediately on %s', async (outcome) => {
      const task = new Task(TaskType.GenerateCostume)
      await task.start(costumeParams)
      const error = new Error('stream failed')
      if (outcome === 'stream failure') {
        vi.mocked(aigcMock.subscribeTaskEvents).mockImplementationOnce(async function* () {
          yield { type: TaskEventType.Snapshot, data: task.data! }
          throw error
        })
      }
      const handler = vi.fn()
      const pending = task.untilCompleted(new ProgressReporter(handler))
      if (outcome === 'stream failure') await expect(pending).rejects.toBe(error)
      else await pending

      expect(vi.getTimerCount()).toBe(0)
      const reports = handler.mock.calls.length
      await vi.advanceTimersByTimeAsync(1000)
      expect(handler).toHaveBeenCalledTimes(reports)
      task.dispose()
    })
  })
})

describe('majorityOf', () => {
  it('returns majority value when count exceeds half', () => {
    expect(majorityOf([1])).toBe(1)
    expect(majorityOf([1, 2, 2])).toBe(2)
    expect(majorityOf([1, 2, 2, 2, 3])).toBe(2)
    expect(majorityOf(['a', 'b', 'a', 'a'])).toBe('a')
  })

  it('returns null when no majority exists', () => {
    expect(majorityOf([1, 2])).toBeNull()
    expect(majorityOf([1, 1, 2, 2])).toBeNull()
    expect(majorityOf(['a', 'b', 'c'])).toBeNull()
  })

  it('returns null for empty array', () => {
    expect(majorityOf([])).toBeNull()
  })
})

describe('inaccessible tasks', () => {
  beforeEach(() => {
    aigcMock.reset()
  })

  it.each([ApiExceptionCode.errorNotFound, ApiExceptionCode.errorUnauthorized])(
    'throws TaskInaccessibleException on %s, short-circuits retries, and skips later cancellation',
    async (code) => {
      const captureSpy = vi.spyOn(exceptionUtils, 'capture')
      const task = new Task(TaskType.GenerateCostume)
      await task.start(costumeParams)
      aigcMock.injectErrorOnce(
        'subscribeTaskEvents',
        new ApiException(code, 'task inaccessible', {
          req: new Request('https://example.com/aigc/tasks/missing/events')
        })
      )

      let caught: unknown
      try {
        await task.untilCompleted()
      } catch (err) {
        caught = err
      }
      expect(caught).toBeInstanceOf(TaskInaccessibleException)
      expect((caught as TaskInaccessibleException).userMessage).toEqual({
        en: 'Task was interrupted. Please try again.',
        zh: '任务已中断，请重试。'
      })
      await expect(task.untilCompleted()).rejects.toBeInstanceOf(TaskInaccessibleException)
      expect(aigcMock.subscribeTaskEvents).toHaveBeenCalledTimes(1)

      await task.tryCancel()
      expect(aigcMock.cancelTask).not.toHaveBeenCalled()
      expect(captureSpy).not.toHaveBeenCalled()
      captureSpy.mockRestore()
      task.dispose()
    }
  )

  it.each([ApiExceptionCode.errorNotFound, ApiExceptionCode.errorUnauthorized])(
    'ignores %s in tryCancel without capturing to Sentry and marks task inaccessible',
    async (code) => {
      const captureSpy = vi.spyOn(exceptionUtils, 'capture')
      const task = new Task(TaskType.GenerateCostume)
      await task.start(costumeParams)
      vi.mocked(aigcMock.cancelTask).mockRejectedValueOnce(
        new ApiException(code, 'task inaccessible', {
          req: new Request('https://example.com/aigc/tasks/missing/cancellation')
        })
      )

      await task.tryCancel()
      expect(aigcMock.cancelTask).toHaveBeenCalledTimes(1)
      expect(captureSpy).not.toHaveBeenCalled()

      await task.tryCancel()
      expect(aigcMock.cancelTask).toHaveBeenCalledTimes(1)
      await expect(task.untilCompleted()).rejects.toBeInstanceOf(TaskInaccessibleException)
      captureSpy.mockRestore()
      task.dispose()
    }
  )

  it('records an interrupted DefaultException derived from Phase actionName without re-triggering transient export', async () => {
    const captureSpy = vi.spyOn(exceptionUtils, 'capture')
    const task = new Task(TaskType.GenerateCostume)
    await task.start(costumeParams)
    aigcMock.injectErrorOnce(
      'subscribeTaskEvents',
      new ApiException(ApiExceptionCode.errorNotFound, 'task not found', {
        req: new Request('https://example.com/aigc/tasks/missing/events')
      })
    )
    const phase = new Phase<string>({ en: 'generate costume image', zh: '生成造型图片' })
    let exportComputations = 0
    const exported = computed(() => {
      exportComputations += 1
      return phase.export()
    })
    expect(exported.value.state).toEqual({ status: 'initial' })
    expect(exportComputations).toBe(1)

    await expect(phase.run((reporter) => task.untilCompleted(reporter) as Promise<any>)).rejects.toBeInstanceOf(
      TaskInaccessibleException
    )
    expect(phase.state.status).toBe('failed')
    if (phase.state.status !== 'failed') throw new Error('expected failed state')
    expect(phase.state.error).toBeInstanceOf(DefaultException)
    expect(phase.state.error.userMessage).toEqual({
      en: 'Could not continue to generate costume image. Please try again.',
      zh: '生成造型图片中断，请重试。'
    })
    expect(captureSpy).not.toHaveBeenCalled()
    expect(exported.value.state).toEqual({ status: 'initial' })
    expect(exportComputations).toBe(1)

    await phase.track(Promise.resolve('done'))
    expect(exported.value.state).toEqual({ status: 'finished', result: 'done' })
    expect(exportComputations).toBe(2)

    phase.reset()
    expect(exported.value.state).toEqual({ status: 'initial' })
    expect(exportComputations).toBe(3)
    captureSpy.mockRestore()
    task.dispose()
  })
})
