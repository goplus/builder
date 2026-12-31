<script setup lang="ts">
import { useMessageHandle } from '@/utils/exception'
import ThumbnailUploader from '@/components/course/management/ThumbnailUploader.vue'
import { UIButton, UIForm, UIFormItem, UIFormDialog, useForm } from '@/components/ui'
import { useLessonEditorState } from './LessonEditorStateProvider.vue'

defineProps<{ visible: boolean }>()
const emit = defineEmits<{ resolved: []; cancelled: [] }>()
const { project, history, editing } = useLessonEditorState()
const form = useForm({ thumbnail: [project.thumbnail] })

const submit = useMessageHandle(
  async () => {
    const { thumbnail } = form.value
    if (thumbnail !== project.thumbnail) {
      await history.doAction({ name: { en: 'Change cover', zh: '更换封面' } }, () => project.setThumbnail(thumbnail))
    }
    await editing.flushSaving()
    emit('resolved')
  },
  { en: 'Failed to change cover', zh: '更换封面失败' }
)

function cancel() {
  if (!submit.isLoading.value) emit('cancelled')
}
</script>

<template>
  <UIFormDialog
    :radar="{ name: 'lesson-cover-modal', desc: 'Change the lesson cover' }"
    :title="$t({ en: 'Change cover', zh: '更换封面' })"
    :visible="visible"
    class="w-120"
    @update:visible="cancel"
  >
    <UIForm :form="form" @submit="!submit.isLoading.value && submit.fn()">
      <UIFormItem path="thumbnail" :label="$t({ en: 'Cover', zh: '封面' })">
        <ThumbnailUploader
          v-model:thumbnail="form.value.thumbnail"
          class="h-50 w-full"
          :disabled="submit.isLoading.value"
        />
      </UIFormItem>
      <footer class="mt-5 flex justify-end gap-3">
        <UIButton type="neutral" :disabled="submit.isLoading.value" @click="cancel">
          {{ $t({ en: 'Cancel', zh: '取消' }) }}
        </UIButton>
        <UIButton type="primary" html-type="submit" :loading="submit.isLoading.value">
          {{ $t({ en: 'Save', zh: '保存' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormDialog>
</template>
