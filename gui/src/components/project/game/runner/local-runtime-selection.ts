import { inject, onScopeDispose, provide, ref, shallowRef, type InjectionKey, type Ref, type ShallowRef } from 'vue'
import { Cancelled } from '@/utils/exception'
import { loadLocalSpxRuntime, type LocalSpxRuntime } from './local-runtime'

type LocalSpxRuntimeSelection = {
  runtime: Readonly<ShallowRef<LocalSpxRuntime | null>>
  isLoading: Readonly<Ref<boolean>>
  load(files: File[]): Promise<void>
  reset(): Promise<void>
}

const localSpxRuntimeSelectionKey: InjectionKey<LocalSpxRuntimeSelection> = Symbol('local-spx-runtime-selection')

export function useProvideLocalSpxRuntimeSelection() {
  const runtime = shallowRef<LocalSpxRuntime | null>(null)
  const isLoading = ref(false)
  let disposed = false

  async function replaceRuntime(selected: LocalSpxRuntime | null) {
    const previous = runtime.value
    runtime.value = selected
    await previous?.dispose()
  }

  const selection: LocalSpxRuntimeSelection = {
    runtime,
    isLoading,
    async load(files) {
      if (disposed || isLoading.value) throw new Cancelled()
      isLoading.value = true
      try {
        const selected = await loadLocalSpxRuntime(files)
        if (disposed) {
          await selected.dispose()
          throw new Cancelled()
        }
        await replaceRuntime(selected)
      } finally {
        isLoading.value = false
      }
    },
    reset: () => replaceRuntime(null)
  }
  provide(localSpxRuntimeSelectionKey, selection)
  onScopeDispose(() => {
    disposed = true
    void selection.reset()
  })
  return selection
}

export function useLocalSpxRuntimeSelection() {
  return inject(localSpxRuntimeSelectionKey, null)
}
