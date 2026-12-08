<script lang="ts" setup>
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { Visibility } from '@/apis/common'
import { projectDescriptionMaxLength, projectInstructionsMaxLength } from '@/apis/project'
import { createProjectRelease } from '@/apis/project-release'
import { cloudHelpers } from '@/models/common/cloud'
import { generateReleaseName } from '@/models/project'
import { isProjectUsingAIInteraction, type GameProject } from '@/models/game/project'
import { UIImg, UIFormModal, UIForm, UIFormItem, UITextInput, UIButton, useForm } from '@/components/ui'
import type { Editing } from '@/components/editor/common/editing'
import stageBg from '@/assets/images/stage-bg.svg'
import ReleaseDescriptionField, { useReleaseDescriptionField } from '../common/ReleaseDescriptionField.vue'
import { updateProjectMetadata, writeProject } from '../common/write'

const props = defineProps<{
  project: GameProject
  editing?: Editing
  visible: boolean
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

const { t } = useI18n()
const [thumbnailUrl, thumbnailUrlLoading] = useRenderableImageUrl(() => props.project.thumbnail)

const form = useForm({
  releaseDescription: useReleaseDescriptionField(props.project.releaseCount === 0),
  projectDescription: [
    props.project.description ?? '',
    (val: string) => validateText(val, projectDescriptionMaxLength)
  ],
  projectInstructions: [
    props.project.instructions ?? '',
    (val: string) => validateText(val, projectInstructionsMaxLength)
  ]
})

function validateText(val: string, maxLength: number) {
  if (val.length > maxLength)
    return t({
      en: `The input must be ${maxLength} characters or fewer.`,
      zh: `输入不能超过 ${maxLength} 个字符。`
    })
  return null
}

function handleCancel() {
  emit('cancelled')
}

const handleSubmit = useMessageHandle(
  async () => {
    const { project, editing } = props
    const signal = project.getSignal()
    const { projectDescription, projectInstructions, releaseDescription } = form.value
    if (isProjectUsingAIInteraction(project)) await project.ensureAIDescription(true, signal)
    await writeProject(project, editing, async (applyWriteMetadata) => {
      // TODO: Reuse autosave once it can persist publish-only changes before release creation.
      // https://github.com/goplus/builder/issues/3896
      // Export the full editor project (including unfinished generations) so publishing preserves them in cloud.
      const serialized = await (editing?.project ?? project).export(signal)
      const { metadata } = await cloudHelpers.save(serialized)
      applyWriteMetadata(metadata)
      const updated = await updateProjectMetadata(project, {
        visibility: Visibility.Public,
        description: projectDescription,
        instructions: projectInstructions
      })
      applyWriteMetadata(updated)
      const { owner, name, revision } = updated
      const release = await createProjectRelease(owner, name, {
        name: generateReleaseName(),
        description: releaseDescription,
        expectedProjectRevision: revision
      })
      applyWriteMetadata({ revision: release.projectRevision })
    })
    emit('resolved')
  },
  { en: 'Failed to publish the project', zh: '发布项目失败' }
)
</script>

<template>
  <UIFormModal
    :radar="{ name: 'project-publish-modal', desc: 'Modal for publishing projects' }"
    :title="$t({ en: `Publish ${project.displayName}`, zh: `发布 ${project.displayName}` })"
    :style="{ width: '560px' }"
    :visible="props.visible"
    @update:visible="handleCancel"
  >
    <UIForm :form="form" has-success-feedback @submit="handleSubmit.fn">
      <p v-if="project.visibility === Visibility.Private" class="mb-6">
        {{
          $t({
            en: 'Published projects will be visible to all XBuilder users.',
            zh: '发布后的项目将对所有 XBuilder 用户可见。'
          })
        }}
      </p>
      <div
        class="mb-6 h-56 w-full overflow-hidden rounded-sm bg-center bg-cover bg-no-repeat"
        :style="{ backgroundImage: `url(${stageBg})` }"
      >
        <UIImg class="h-full w-full" :src="thumbnailUrl" :loading="thumbnailUrlLoading" size="contain" />
      </div>
      <ReleaseDescriptionField v-model:value="form.value.releaseDescription" />
      <UIFormItem :label="$t({ en: 'Project description', zh: '项目描述' })" path="projectDescription">
        <UITextInput
          ref="aboutProjectInput"
          v-model:value="form.value.projectDescription"
          v-radar="{ name: 'project-description-input', desc: 'Input field for project description' }"
          type="textarea"
          :placeholder="
            $t({
              en: 'What is this project about? How did you make it?',
              zh: '这个项目是关于什么的？你是如何创作的？'
            })
          "
        />
      </UIFormItem>
      <UIFormItem :label="$t({ en: 'Play instructions', zh: '操作说明' })" path="projectInstructions">
        <UITextInput
          v-model:value="form.value.projectInstructions"
          v-radar="{ name: 'play-instructions-input', desc: 'Input field for project play instructions' }"
          type="textarea"
          :placeholder="
            $t({
              en: 'Tell others how to play in your project',
              zh: '告诉其他用户在项目中如何操作'
            })
          "
        />
      </UIFormItem>
      <footer class="mt-5 flex justify-end gap-3">
        <UIButton
          v-radar="{ name: 'cancel-button', desc: 'Click to cancel project publishing' }"
          type="neutral"
          @click="handleCancel"
        >
          {{ $t({ en: 'Cancel', zh: '取消' }) }}
        </UIButton>
        <UIButton
          v-radar="{ name: 'publish-button', desc: 'Click to publish project' }"
          type="primary"
          html-type="submit"
          :loading="handleSubmit.isLoading.value"
        >
          {{ $t({ en: 'Publish', zh: '发布' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormModal>
</template>
