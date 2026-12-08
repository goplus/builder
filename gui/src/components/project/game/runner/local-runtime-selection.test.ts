import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { Cancelled } from '@/utils/exception'
import { useProvideLocalSpxRuntimeSelection } from './local-runtime-selection'
import * as runtimeLoader from './local-runtime'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function makeRuntime() {
  return {
    baseUrl: '/spx-runtime-preview/runtime',
    retain: vi.fn(),
    dispose: vi.fn().mockResolvedValue(undefined)
  } satisfies runtimeLoader.LocalSpxRuntime
}

function mountSelection() {
  let selection!: ReturnType<typeof useProvideLocalSpxRuntimeSelection>
  const wrapper = mount(
    defineComponent({
      setup() {
        selection = useProvideLocalSpxRuntimeSelection()
        return () => null
      }
    })
  )
  return { selection, wrapper }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('local runtime selection', () => {
  it('cancels a second load while loading the selected runtime', async () => {
    const pending = deferred<runtimeLoader.LocalSpxRuntime>()
    const loadRuntime = vi.spyOn(runtimeLoader, 'loadLocalSpxRuntime').mockReturnValueOnce(pending.promise)
    const runtime = makeRuntime()
    const files = [new File(['runtime'], 'runner.html')]
    const { selection, wrapper } = mountSelection()
    onTestFinished(() => wrapper.unmount())

    const loading = selection.load(files)
    await expect(selection.load([])).rejects.toBeInstanceOf(Cancelled)
    expect(loadRuntime).toHaveBeenCalledExactlyOnceWith(files)

    pending.resolve(runtime)
    await loading
    expect(selection.runtime.value).toBe(runtime)
    expect(selection.isLoading.value).toBe(false)
  })

  it('releases the selected runtime on reset', async () => {
    const runtime = makeRuntime()
    vi.spyOn(runtimeLoader, 'loadLocalSpxRuntime').mockResolvedValueOnce(runtime)
    const { selection, wrapper } = mountSelection()
    onTestFinished(() => wrapper.unmount())
    await selection.load([])

    await selection.reset()

    expect(runtime.dispose).toHaveBeenCalledOnce()
    expect(selection.runtime.value).toBeNull()
  })

  it('releases the runtime and cancels the load if the provider unmounts first', async () => {
    const pending = deferred<runtimeLoader.LocalSpxRuntime>()
    vi.spyOn(runtimeLoader, 'loadLocalSpxRuntime').mockReturnValueOnce(pending.promise)
    const { selection, wrapper } = mountSelection()

    const loading = selection.load([])
    wrapper.unmount()

    const runtime = makeRuntime()
    pending.resolve(runtime)
    await expect(loading).rejects.toBeInstanceOf(Cancelled)
    expect(runtime.dispose).toHaveBeenCalledOnce()
    expect(selection.runtime.value).toBeNull()
    expect(selection.isLoading.value).toBe(false)
  })
})
