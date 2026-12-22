<script lang="ts">
export interface IRenameTarget {
  /** Current name */
  name: string
  /** Validate the new name */
  validateName(newName: string): LocaleMessage | null | undefined
  /** Apply the new name */
  applyName(newName: string): Promise<void>
  /** Tip for new name input */
  inputTip: LocaleMessage
  /** Extra warning message */
  warning: LocaleMessage | null
}
</script>

<script setup lang="ts">
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { UIFormDialog, UIButton, UITextInput, UIForm, UIFormItem, useForm, UIIcon } from '@/components/ui'
import { useMessageHandle } from '@/utils/exception'

const props = defineProps<{
  visible: boolean
  target: IRenameTarget
}>()

const emit = defineEmits<{
  resolved: [void]
  cancelled: []
}>()

const { t } = useI18n()

const form = useForm({
  name: [props.target.name, validateName]
})

const handleSubmit = useMessageHandle(
  async () => {
    if (form.value.name !== props.target.name) {
      await props.target.applyName(form.value.name)
    }
    emit('resolved')
  },
  {
    en: 'Failed to rename',
    zh: '重命名失败'
  }
)

function validateName(name: string) {
  if (name === props.target.name) return
  return t(props.target.validateName(name) ?? null)
}
</script>

<template>
  <UIFormDialog
    :radar="{ name: 'rename-modal', desc: 'Modal for renaming items' }"
    class="rename-modal"
    style="width: 512px"
    :title="$t({ en: 'Rename', zh: '重命名' })"
    :visible="visible"
    @update:visible="emit('cancelled')"
  >
    <UIForm :form="form" has-success-feedback @submit="handleSubmit.fn">
      <UIFormItem path="name">
        <UITextInput
          v-model:value="form.value.name"
          v-radar="{ name: 'name-input', desc: 'Input field for new name' }"
        />
        <template #tip>{{ $t(target.inputTip) }}</template>
      </UIFormItem>
      <p v-if="target.warning != null" class="mt-3 flex items-start gap-2 text-yellow-500">
        <UIIcon class="h-5.5 flex-none" type="warning" />
        {{ $t(target.warning) }}
      </p>
      <footer class="mt-10 flex justify-end gap-xl">
        <UIButton
          v-radar="{ name: 'cancel-button', desc: 'Click to cancel renaming' }"
          type="neutral"
          @click="emit('cancelled')"
        >
          {{ $t({ en: 'Cancel', zh: '取消' }) }}
        </UIButton>
        <UIButton
          v-radar="{ name: 'confirm-button', desc: 'Click to confirm renaming' }"
          type="primary"
          html-type="submit"
          :loading="handleSubmit.isLoading.value"
        >
          {{ $t({ en: 'Confirm', zh: '确认' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormDialog>
</template>
