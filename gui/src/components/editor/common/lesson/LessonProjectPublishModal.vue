<script setup lang="ts">
import { useMessageHandle } from '@/utils/exception'
import { Visibility } from '@/apis/project'
import type { IProject } from '@/models/project'
import ReleaseDescriptionField, {
  useReleaseDescriptionField
} from '@/components/project/common/ReleaseDescriptionField.vue'
import { UIButton, UIForm, UIFormDialog, useForm } from '@/components/ui'

const props = defineProps<{
  visible: boolean
  project: IProject
  publish: (description: string) => Promise<void>
}>()
const emit = defineEmits<{ resolved: []; cancelled: [] }>()
const form = useForm({ releaseDescription: useReleaseDescriptionField(props.project.metadata.releaseCount === 0) })

const submit = useMessageHandle(
  async () => {
    await props.publish(form.value.releaseDescription)
    emit('resolved')
  },
  { en: 'Failed to publish lesson', zh: '发布这节课失败' }
)

function cancel() {
  if (!submit.isLoading.value) emit('cancelled')
}
</script>

<template>
  <UIFormDialog
    :radar="{ name: 'lesson-publish-modal', desc: 'Publish a lesson release' }"
    :title="$t({ en: 'Publish lesson', zh: '发布这节课' })"
    :visible="visible"
    class="w-120"
    @update:visible="cancel"
  >
    <UIForm :form="form" @submit="!submit.isLoading.value && submit.fn()">
      <p class="mb-5">
        {{
          project.metadata.visibility === Visibility.Private
            ? $t({
                en: 'Publishing will make this private lesson public. Learners will see the version you publish.',
                zh: '发布后，这节私有课将公开。学习者将看到本次发布的版本。'
              })
            : $t({
                en: 'Learners will see this version of the lesson. Later edits will stay in your draft until you publish again.',
                zh: '学习者将看到本次发布的版本。后续修改将保存到草稿，直到你再次发布。'
              })
        }}
      </p>
      <ReleaseDescriptionField v-model:value="form.value.releaseDescription" />
      <footer class="mt-5 flex justify-end gap-3">
        <UIButton type="neutral" :disabled="submit.isLoading.value" @click="cancel">
          {{ $t({ en: 'Cancel', zh: '取消' }) }}
        </UIButton>
        <UIButton
          v-radar="{ name: 'publish-button', desc: 'Publish this lesson release' }"
          type="primary"
          html-type="submit"
          :loading="submit.isLoading.value"
        >
          {{ $t({ en: 'Publish', zh: '发布' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormDialog>
</template>
