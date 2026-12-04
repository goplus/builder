<script setup lang="ts">
import { useMessageHandle } from '@/utils/exception'
import { Visibility } from '@/apis/project'
import ReleaseDescriptionField, {
  useReleaseDescriptionField
} from '@/components/project/common/ReleaseDescriptionField.vue'
import { UIButton, UIForm, UIFormModal, useForm } from '@/components/ui'
import type { CourseProject } from './course-project-draft'

const props = defineProps<{
  visible: boolean
  project: CourseProject
  publish: (description: string) => Promise<void>
}>()
const emit = defineEmits<{ resolved: []; cancelled: [] }>()
const form = useForm({ releaseDescription: useReleaseDescriptionField(props.project.metadata.releaseCount === 0) })

const submit = useMessageHandle(
  async () => {
    await props.publish(form.value.releaseDescription)
    emit('resolved')
  },
  { en: 'Failed to publish course', zh: '发布课程失败' }
)

function cancel() {
  if (!submit.isLoading.value) emit('cancelled')
}
</script>

<template>
  <UIFormModal
    :radar="{ name: 'course-publish-modal', desc: 'Publish a course release' }"
    :title="$t({ en: 'Publish course', zh: '发布课程' })"
    :visible="visible"
    class="w-120"
    @update:visible="cancel"
  >
    <UIForm :form="form" @submit="!submit.isLoading.value && submit.fn()">
      <p class="mb-5">
        {{
          project.metadata.visibility === Visibility.Private
            ? $t({
                en: 'Publishing will make this private course public. Learners will see the version you publish.',
                zh: '发布后，此私有课程将公开。学习者将看到本次发布的版本。'
              })
            : $t({
                en: 'Learners will see this version of the course. Later edits will stay in your draft until you publish again.',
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
          v-radar="{ name: 'publish-button', desc: 'Publish this course release' }"
          type="primary"
          html-type="submit"
          :loading="submit.isLoading.value"
        >
          {{ $t({ en: 'Publish', zh: '发布' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormModal>
</template>
