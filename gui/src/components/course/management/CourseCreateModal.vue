<script lang="ts" setup>
import { onUnmounted } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import type { CourseKind, TutorialCourse } from '@/apis/course-series'
import { Visibility, projectNameMaxLength, projectDisplayNameMaxLength } from '@/apis/project'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { saveFile, saveFiles } from '@/models/common/cloud'
import { useUpdateCourseSeries } from '@/stores/course-series'
import { createStarterCourseFiles } from '@/components/editor/playground-course/starter'
import { defaultCourseThumbnail } from '@/components/project/common/default-course-thumbnail'
import { createDefaultProject } from '@/components/project/game/default-project'
import { UIButton, UIForm, UIFormItem, UIFormModal, UITextInput, useForm, useMessage } from '@/components/ui'
import ThumbnailUploader from './ThumbnailUploader.vue'
import { CourseCreation } from './course-creation'
import { courseProjectTypes } from './kind'

const props = defineProps<{
  visible: boolean
  series: TutorialCourse
  unitID?: string | null
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [projectName: string]
}>()

const i18n = useI18n()
const m = useMessage()

const creation = new CourseCreation(props.series.id, useUpdateCourseSeries(), props.unitID)
onUnmounted(() => creation.abandon())

const form = useForm({
  name: [
    '',
    (value: string) => {
      if (!/^[\w-]+$/.test(value))
        return i18n.t({
          en: 'Use only A–Z, a–z, 0–9, hyphens (-), and underscores (_).',
          zh: '仅限英文字母、数字、连字符（-）和下划线（_）。'
        })
      if (value.length > projectNameMaxLength)
        return i18n.t({
          en: `The project name must be ${projectNameMaxLength} characters or fewer.`,
          zh: `项目名不能超过 ${projectNameMaxLength} 个字符。`
        })
      return null
    }
  ],
  title: [
    '',
    (v: string) => {
      if (v === '') return i18n.t({ en: 'Please enter lesson title', zh: '请输入课时标题' })
      if (v.length > projectDisplayNameMaxLength)
        return i18n.t({
          en: `Title too long (max ${projectDisplayNameMaxLength} chars)`,
          zh: `标题过长（最多 ${projectDisplayNameMaxLength} 字符）`
        })
      return null
    }
  ],
  thumbnail: [defaultCourseThumbnail]
})

async function buildStarterContent(kind: CourseKind) {
  if (kind === 'guided') {
    const project = new GuidedCourseProject()
    try {
      project.setEntrypoint('/')
      return (await saveFiles(project.exportFiles())).fileCollection
    } finally {
      project.dispose()
    }
  }
  const project = await createDefaultProject('', '', [])
  try {
    const { fileCollection } = await saveFiles(createStarterCourseFiles(project.exportFiles()))
    return fileCollection
  } finally {
    project.dispose()
  }
}

function handleClose() {
  // Closing unmounts the modal, which abandons the creation; a creation still under way would not be cleaned up.
  if (handleSubmit.isLoading.value) return
  emit('cancelled')
}

const handleSubmit = useMessageHandle(
  async () => {
    const { name, title, thumbnail } = form.value
    const { course } = await m.withLoading(
      creation.run(async () => ({
        type: courseProjectTypes[props.series.kind],
        visibility: Visibility.Private,
        name,
        displayName: title,
        thumbnail: await saveFile(thumbnail),
        files: await buildStarterContent(props.series.kind)
      })),
      i18n.t({ en: 'Creating lesson', zh: '创建课时中' })
    )
    m.success(i18n.t({ en: 'Lesson created', zh: '课时已创建' }))
    emit('resolved', course.name)
  },
  {
    en: 'Failed to create lesson',
    zh: '创建课时失败'
  }
)

/** Submit unless a submission is under way, which pressing Enter or clicking again would start a second time. */
function submitIfIdle() {
  if (!handleSubmit.isLoading.value) void handleSubmit.fn()
}
</script>

<template>
  <UIFormModal
    :radar="{ name: 'course-create-modal', desc: 'Create a course project' }"
    :visible="visible"
    :title="$t({ en: 'Create lesson', zh: '新建课时' })"
    class="w-120 max-w-[calc(100vw-2rem)]"
    @update:visible="handleClose"
  >
    <UIForm :form="form" @submit="submitIfIdle">
      <UIFormItem path="name" :label="$t({ en: 'Project name', zh: '项目名' })">
        <UITextInput
          v-model:value="form.value.name"
          v-radar="{ name: 'project-name-input', desc: 'Project name in the course URL' }"
        />
      </UIFormItem>
      <UIFormItem class="mt-0" path="title" :label="$t({ en: 'Title', zh: '标题' })">
        <UITextInput
          v-model:value="form.value.title"
          v-radar="{ name: 'title-input', desc: 'Input for the course title' }"
          :placeholder="$t({ en: 'Enter lesson title', zh: '请输入课时标题' })"
        />
      </UIFormItem>

      <UIFormItem path="thumbnail" :label="$t({ en: 'Cover', zh: '封面' })">
        <ThumbnailUploader
          v-model:thumbnail="form.value.thumbnail"
          :disabled="handleSubmit.isLoading.value"
          class="h-50 w-full"
        />
      </UIFormItem>
      <footer class="mt-5 flex justify-end gap-3">
        <UIButton type="neutral" :disabled="handleSubmit.isLoading.value" @click="handleClose">
          {{ $t({ en: 'Cancel', zh: '取消' }) }}
        </UIButton>
        <UIButton
          v-radar="{ name: 'submit-button', desc: 'Click to save the course' }"
          type="primary"
          :loading="handleSubmit.isLoading.value"
          html-type="submit"
        >
          {{ $t({ en: 'Create', zh: '创建' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormModal>
</template>
