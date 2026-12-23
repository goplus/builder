<template>
  <UIFormDialog
    :radar="{ name: 'sound-recorder-modal', desc: 'Modal for recording sounds' }"
    :visible="visible"
    :title="$t({ en: 'Record Sound', zh: '录制声音' })"
    center-title
    @update:visible="handleFormModalVisibleUpdate"
  >
    <SoundRecorder
      :history="history"
      :signal="signal"
      :project="project"
      @saved="handleSaved"
      @record-started="recordStarted = true"
    />
  </UIFormDialog>
</template>
<script setup lang="ts">
import type { History } from '@/components/editor/common/history'
import { ref } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import type { Sound } from '@/models/game/sound'
import type { GameProject } from '@/models/game/project'
import { useModalSignal, UIFormDialog, useConfirmDialog } from '@/components/ui'
import SoundRecorder from './SoundRecorder.vue'

const recordStarted = ref(false)

const props = defineProps<{
  history: History
  visible: boolean
  project: GameProject
}>()

const signal = useModalSignal(props)
const emit = defineEmits<{
  resolved: [sound: Sound]
  cancelled: []
}>()

const i18n = useI18n()
const withConfirm = useConfirmDialog()

const handleFormModalVisibleUpdate = useMessageHandle(async (visible: boolean) => {
  if (visible) return
  if (recordStarted.value) {
    await withConfirm({
      type: 'warning',
      title: i18n.t({ en: 'Close the recorder?', zh: '退出录音？' }),
      content: i18n.t({
        en: 'Unsaved work will be lost.',
        zh: '未保存的内容会丢失。'
      }),
      confirmText: i18n.t({ en: 'Close', zh: '退出' })
    })
  }
  emit('cancelled')
}).fn

function handleSaved(sound: Sound) {
  emit('resolved', sound)
}
</script>
