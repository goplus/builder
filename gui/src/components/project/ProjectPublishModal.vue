<script lang="ts" setup>
import dayjs from 'dayjs'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { isProjectUsingAIInteraction } from '@/utils/project'
import { Visibility } from '@/apis/common'
import { projectDescriptionMaxLength, projectInstructionsMaxLength } from '@/apis/project'
import { createProjectRelease, projectReleaseDescriptionMaxLength } from '@/apis/project-release'
import { cloudHelpers, saveFile } from '@/models/common/cloud'
import type { SpxProject } from '@/models/spx/project'
import { UIImg, UIFormModal, UIForm, UIFormItem, UITextInput, UIButton, useForm } from '@/components/ui'
import type { Editing } from '@/components/editor/editing'
import stageBg from '@/assets/images/stage-bg.svg'
import { updateProjectMetadata, writeProject } from './write'

const props = defineProps<{
  project: SpxProject
  editing?: Pick<Editing, 'applyWriteMetadata' | 'exportProject' | 'flushSaving' | 'writeToCloud'>
  visible: boolean
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

const { t } = useI18n()
const [thumbnailUrl, thumbnailUrlLoading] = useRenderableImageUrl(() => props.project.thumbnail)

/** If this is the first time the project is published */
const firstTime = props.project.releaseCount === 0

let defaultDescription = ''
if (firstTime) {
  defaultDescription = t({
    en: '🎉 First release!',
    zh: '🎉 第一版正式发布！'
  })
}

const form = useForm({
  releaseDescription: [defaultDescription, validateReleaseDescription],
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

function validateReleaseDescription(val: string) {
  if (val.trim() === '') return t({ en: 'Enter a release description.', zh: '请填写本次发布内容。' })
  return validateText(val, projectReleaseDescriptionMaxLength)
}

function handleCancel() {
  emit('cancelled')
}

function generateReleaseName() {
  const timeStr = dayjs().tz('UTC').format('YYYYMMDDHHmmss')
  const build = `${timeStr}.${Math.random().toString(16).slice(2, 8)}`
  return `v0.0.0+${build}`
}

const handleSubmit = useMessageHandle(
  async () => {
    const { project, editing } = props
    const signal = project.getSignal()
    const { projectDescription, projectInstructions, releaseDescription } = form.value
    await editing?.flushSaving()
    await project.flushThumbnail()
    const usesAI = isProjectUsingAIInteraction(project)
    if (usesAI) {
      await project.ensureAIDescription(true, signal, {
        description: projectDescription,
        instructions: projectInstructions
      })
    }
    await writeProject(project, editing, async (applyWriteMetadata) => {
      let owner: string
      let name: string
      let revision: number
      if (usesAI) {
        // Persist updated AI description files alongside any editor generation drafts in one save.
        const serialized = await (editing != null ? editing.exportProject(signal) : project.export(signal))
        const { metadata } = await cloudHelpers.save({
          metadata: {
            ...serialized.metadata,
            visibility: Visibility.Public,
            description: projectDescription,
            instructions: projectInstructions
          },
          files: serialized.files
        })
        applyWriteMetadata(metadata)
        owner = metadata.owner
        name = metadata.name
        revision = metadata.revision
      } else {
        const thumbnail = project.thumbnail != null ? await saveFile(project.thumbnail, { signal }) : null
        const updated = await updateProjectMetadata(project, {
          visibility: Visibility.Public,
          description: projectDescription,
          instructions: projectInstructions,
          ...(thumbnail != null && { thumbnail })
        })
        applyWriteMetadata(updated)
        owner = updated.owner
        name = updated.name
        revision = updated.revision
      }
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
      <UIFormItem :label="$t({ en: 'Release description', zh: '发布内容' })" path="releaseDescription">
        <UITextInput
          v-model:value="form.value.releaseDescription"
          v-radar="{ name: 'release-description-input', desc: 'Input field for release description' }"
          type="textarea"
          :placeholder="$t({ en: 'What is new in this release?', zh: '这次发布有什么新内容？' })"
        />
      </UIFormItem>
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
