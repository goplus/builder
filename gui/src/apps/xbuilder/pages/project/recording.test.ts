import { flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { FS } from '@/models/common/fs'
import { mountPages, setupPageTests, signIn } from '@/apps/xbuilder/pages/test'
import { Sound } from '@/models/game/sound'
import { UIButton } from '@/components/ui'
import GameEditorStateProvider from '@/components/editor/game/GameEditorStateProvider.vue'
import SoundRecorder from '@/components/editor/game/stage/sound/SoundRecorder.vue'

vi.mock('@/components/editor/game/stage/sound/waveform/WaveformPlayer.vue', () => ({
  default: { render: () => null }
}))

const exportWav = vi.hoisted(() => vi.fn<() => Promise<Blob>>())
vi.mock('@/components/editor/game/stage/sound/waveform/WaveformRecorder.vue', async () => {
  const { defineComponent } = await import('vue')
  return {
    default: defineComponent({
      mounted() {
        this.$emit('recordStopped')
      },
      methods: { exportWav },
      render: () => null
    })
  }
})

describe('recording a sound', () => {
  setupPageTests()

  async function startRecording() {
    await signIn()
    const { wrapper, router } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sounds quick entry"]').exists()).toBe(true), {
      timeout: 4000
    })
    const { project, history } = wrapper.getComponent(GameEditorStateProvider).props('state')
    await wrapper.get('[aria-label="Sounds quick entry"]').trigger('click')
    await wrapper.get('[aria-label="Add sound button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Record sound"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Record sound"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.findComponent(SoundRecorder).exists()).toBe(true))
    const recorder = wrapper.getComponent(SoundRecorder)
    const button = (icon: string) => recorder.findAllComponents(UIButton).find((b) => b.props('icon') === icon)!
    await button('microphone').trigger('click')
    await flushPromises()

    return { project, history, router, save: () => button('check').trigger('click') }
  }

  it('adds the recording as one undoable edit', async () => {
    const { project, history, save } = await startRecording()
    exportWav.mockResolvedValue(new Blob([], { type: 'audio/wav' }))
    vi.spyOn(Sound, 'create').mockImplementation(async (name, file) => new Sound(new FS(), name, file))
    await save()
    await vi.waitFor(() => expect(project.sounds).toHaveLength(1))
    expect(history.getUndoAction()?.name.en).toBe('Add recording')
    await history.undo()
    expect(project.sounds).toHaveLength(0)
    expect(history.getUndoAction()).toBeNull()
  })

  it.each(['exportWav', 'Sound.create'])('does not add a sound after leaving during %s', async (step) => {
    const { project, history, router, save } = await startRecording()
    let resume!: () => void
    const pending = new Promise<void>((resolve) => {
      resume = resolve
    })
    exportWav.mockImplementation(async () => {
      if (step === 'exportWav') await pending
      return new Blob([], { type: 'audio/wav' })
    })
    const create = vi.spyOn(Sound, 'create').mockImplementation(async (name, file) => {
      if (step === 'Sound.create') await pending
      return new Sound(new FS(), name, file)
    })
    await save()
    await flushPromises()
    expect(exportWav).toHaveBeenCalledOnce()
    if (step !== 'exportWav') expect(create).toHaveBeenCalledOnce()
    await router.push('/explore')
    await vi.waitFor(() => expect(project.isDisposed).toBe(true))
    resume()
    await flushPromises()
    expect(project.sounds).toHaveLength(0)
    expect(history.getUndoAction()).toBeNull()
  })
})
