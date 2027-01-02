<script lang="ts" setup>
import { computed, onUnmounted, shallowReactive } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import type { CourseKind, Course } from '@/apis/course'
import {
  isProjectNameTaken,
  stringifyProjectFullName,
  type AddProjectParams,
  type ProjectRecordData,
  Visibility,
  projectNameMaxLength,
  projectDisplayNameMaxLength
} from '@/apis/project'
import { FS } from '@/models/common/fs'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { createFileWithUniversalUrl, saveFile, saveFiles } from '@/models/common/cloud/file'
import type { File } from '@/models/common/file'
import { toPortableLayout } from '@/models/common/portable-layout'
import { getValidName } from '@/models/common/name'
import { useUpdateCourse } from '@/stores/course'
import { createStarterLessonFiles } from '@/components/editor/playground-lesson/starter'
import { defaultCourseThumbnail } from '@/components/project/common/default-course-thumbnail'
import { createDefaultProject } from '@/components/project/game/default-project'
import { UIButton, UIForm, UIFormItem, UIFormDialog, UITextInput, useForm, useMessage } from '@/components/ui'
import ThumbnailUploader from './ThumbnailUploader.vue'
import { LessonCreation } from './lesson-creation'
import { lessonProjectTypes } from './kind'

const props = defineProps<{
  visible: boolean
  course: Course
  lessons: ProjectRecordData[]
  unitID?: string | null
  /** Duplicate this lesson immediately after it, ignoring unitID. */
  source?: ProjectRecordData
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [projectName: string]
}>()

const i18n = useI18n()
const m = useMessage()

const source = props.source
const creation = shallowReactive(
  new LessonCreation(
    props.course.id,
    useUpdateCourse(),
    source != null
      ? { afterLesson: stringifyProjectFullName(source.owner, source.name) }
      : props.unitID == null
        ? 'end'
        : { unit: props.unitID }
  )
)
onUnmounted(() => creation.abandon())

let initialName = ''
let initialTitle = ''
let initialThumbnail: File | null = defaultCourseThumbnail
if (source != null) {
  const { lessons } = props
  initialName = getValidName(source.name, (name) => !lessons.some((lesson) => lesson.name === name))
  initialTitle = getValidName(
    source.displayName || source.name,
    (title) => !lessons.some((lesson) => lesson.displayName === title)
  )
  initialThumbnail = source.thumbnail === '' ? null : createFileWithUniversalUrl(source.thumbnail)
}

const form = useForm({
  name: [
    initialName,
    async (value: string) => {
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
      // A retry only adds the already-created project to its course.
      if (creation.createdProject != null) return null
      try {
        if (await isProjectNameTaken(props.course.owner, value))
          return i18n.t({ en: `Project ${value} already exists`, zh: `项目 ${value} 已存在` })
      } catch {
        return i18n.t({ en: 'Could not check the project name. Try again.', zh: '无法检查项目名，请重试。' })
      }
      return null
    }
  ],
  title: [
    initialTitle,
    (v: string) => {
      if (v === '') return i18n.t({ en: 'Please enter lesson title', zh: '请输入这节课的标题' })
      if (v.length > projectDisplayNameMaxLength)
        return i18n.t({
          en: `Title too long (max ${projectDisplayNameMaxLength} chars)`,
          zh: `标题过长（最多 ${projectDisplayNameMaxLength} 字符）`
        })
      return null
    }
  ],
  thumbnail: [initialThumbnail]
})

async function buildStarterContent(kind: CourseKind) {
  if (kind === 'guided') {
    const project = new GuidedLessonProject(new FS())
    try {
      project.setEntrypoint('/')
      return (await saveFiles(project.export().files)).fileCollection
    } finally {
      project.dispose()
    }
  }
  const project = await createDefaultProject([])
  try {
    const { fileCollection } = await saveFiles(createStarterLessonFiles(toPortableLayout(project.export())))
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

async function buildProjectParams(): Promise<AddProjectParams> {
  const { name, title, thumbnail } = form.value
  const common = {
    name,
    displayName: title,
    visibility: Visibility.Private,
    thumbnail: thumbnail == null ? '' : await saveFile(thumbnail)
  }
  if (source != null) {
    const { type, files, description, instructions, extraSettings } = source
    return { ...common, type, files, description, instructions, extraSettings }
  }
  const { kind } = props.course
  return { ...common, type: lessonProjectTypes[kind], files: await buildStarterContent(kind) }
}

const handleSubmit = useMessageHandle(
  async () => {
    const { project } = await m.withLoading(
      creation.run(buildProjectParams),
      i18n.t({ en: 'Creating lesson', zh: '正在创建这节课' })
    )
    m.success(i18n.t({ en: 'Lesson created', zh: '这节课已创建' }))
    emit('resolved', project.name)
  },
  {
    en: 'Failed to create lesson',
    zh: '创建这节课失败'
  }
)

const fieldsDisabled = computed(() => handleSubmit.isLoading.value || creation.createdProject != null)

/** Submit unless a submission is under way, which pressing Enter or clicking again would start a second time. */
function submitIfIdle() {
  if (!handleSubmit.isLoading.value) void handleSubmit.fn()
}
</script>

<template>
  <UIFormDialog
    :radar="{ name: 'lesson-create-modal', desc: source ? 'Duplicate a lesson project' : 'Create a lesson project' }"
    :visible="visible"
    :title="$t(source ? { en: 'Duplicate lesson', zh: '复制这节课' } : { en: 'Create lesson', zh: '新建一课' })"
    class="w-120 max-w-[calc(100vw-2rem)]"
    @update:visible="handleClose"
  >
    <UIForm :form="form" @submit="submitIfIdle">
      <UIFormItem path="name" :label="$t({ en: 'Project name', zh: '项目名' })">
        <UITextInput
          v-model:value="form.value.name"
          v-radar="{ name: 'project-name-input', desc: 'Project name in the lesson URL' }"
          :disabled="fieldsDisabled"
        />
      </UIFormItem>
      <UIFormItem class="mt-0" path="title" :label="$t({ en: 'Title', zh: '标题' })">
        <UITextInput
          v-model:value="form.value.title"
          v-radar="{ name: 'title-input', desc: 'Input for the lesson title' }"
          :disabled="fieldsDisabled"
          :placeholder="$t({ en: 'Enter the lesson title', zh: '请输入这节课的标题' })"
        />
      </UIFormItem>

      <UIFormItem path="thumbnail" :label="$t({ en: 'Cover', zh: '封面' })">
        <ThumbnailUploader v-model:thumbnail="form.value.thumbnail" :disabled="fieldsDisabled" class="h-50 w-full" />
      </UIFormItem>
      <footer class="mt-5 flex justify-end gap-3">
        <UIButton type="neutral" :disabled="handleSubmit.isLoading.value" @click="handleClose">
          {{ $t({ en: 'Cancel', zh: '取消' }) }}
        </UIButton>
        <UIButton
          v-radar="{ name: 'submit-button', desc: 'Click to save the lesson' }"
          type="primary"
          :loading="handleSubmit.isLoading.value"
          html-type="submit"
        >
          {{ $t(creation.createdProject == null ? { en: 'Create', zh: '创建' } : { en: 'Retry', zh: '重试' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormDialog>
</template>
