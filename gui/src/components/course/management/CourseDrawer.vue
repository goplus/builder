<script lang="ts" setup>
import { onUnmounted, useTemplateRef } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import type { CourseKind, CourseSeries } from '@/apis/course-series'
import { Visibility, projectNameMaxLength, projectDisplayNameMaxLength, type ProjectData } from '@/apis/project'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { saveFile, saveFiles } from '@/models/common/cloud'
import { useUpdateCourseSeries } from '@/stores/course-series'
import { validateGuidedCourseEntrypoint } from '@/components/course/guided-entrypoint'
import { createStarterCourseFiles } from '@/components/course-editor/starter'
import {
  createDefaultProject,
  defaultProjectThumbnail,
  defaultProjectThumbnailUrl
} from '@/components/project/default-project'
import { UIButton, UIDrawer, UIForm, UIFormItem, UITextInput, useForm, useMessage } from '@/components/ui'
import ThumbnailUploader from './ThumbnailUploader.vue'
import { CourseCreation } from './course-creation'
import { useDrawerFormChanges } from './drawer-form'
import { courseProjectTypes } from './kind'

type CourseInfo = Pick<ProjectData, 'displayName' | 'thumbnail'>

const props = defineProps<{
  visible: boolean
  action:
    | { initial: CourseInfo & { name: string }; save: (info: CourseInfo) => Promise<void> }
    | { series: CourseSeries; unitID?: string | null }
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [projectName: string]
}>()

const i18n = useI18n()
const m = useMessage()

const action =
  'series' in props.action
    ? {
        ...props.action,
        creation: new CourseCreation(props.action.series.id, useUpdateCourseSeries(), props.action.unitID)
      }
    : props.action
// A failed creation stays available for retry until the author closes the drawer.
if ('creation' in action) onUnmounted(() => action.creation.abandon())
const initial = 'initial' in action ? action.initial : null
const isEditMode = initial != null

const form = useForm({
  name: [
    initial?.name ?? '',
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
  entrypoint: [
    '/',
    (value: string) => {
      const error = validateGuidedCourseEntrypoint(value)
      return error && i18n.t(error)
    }
  ],
  title: [
    initial?.displayName || initial?.name || '',
    (v: string) => {
      if (v === '') return i18n.t({ en: 'Please enter course title', zh: '请输入课程标题' })
      if (v.length > projectDisplayNameMaxLength)
        return i18n.t({
          en: `Title too long (max ${projectDisplayNameMaxLength} chars)`,
          zh: `标题过长（最多 ${projectDisplayNameMaxLength} 字符）`
        })
      return null
    }
  ],
  thumbnail: [initial?.thumbnail ?? '']
})

const thumbnailUploader = useTemplateRef('thumbnailUploader')
const { confirmDiscard } = useDrawerFormChanges(() => form.value)

async function buildStarterContent(kind: CourseKind) {
  if (kind === 'guided') {
    const project = new GuidedCourseProject()
    try {
      project.setEntrypoint(form.value.entrypoint)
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

const handleClose = useMessageHandle(async () => {
  // Closing unmounts the drawer, which abandons the creation; a creation still under way would not be cleaned up.
  if (handleSubmit.isLoading.value) return
  await confirmDiscard()
  emit('cancelled')
}).fn

const handleSubmit = useMessageHandle(
  async () => {
    const { name, title, thumbnail } = form.value
    if ('initial' in action) {
      await m.withLoading(
        action.save({ displayName: title, thumbnail }),
        i18n.t({ en: 'Updating course', zh: '更新课程中' })
      )
      m.success(i18n.t({ en: 'Course updated', zh: '课程已更新' }))
      emit('resolved', action.initial.name)
      return
    }
    const { course } = await m.withLoading(
      action.creation.run(async () => ({
        type: courseProjectTypes[action.series.kind],
        visibility: Visibility.Private,
        name,
        displayName: title,
        thumbnail: thumbnail || (await saveFile(defaultProjectThumbnail)),
        files: await buildStarterContent(action.series.kind)
      })),
      i18n.t({ en: 'Creating course', zh: '创建课程中' })
    )
    m.success(i18n.t({ en: 'Course created', zh: '课程已创建' }))
    emit('resolved', course.name)
  },
  {
    en: isEditMode ? 'Failed to update course' : 'Failed to create course',
    zh: isEditMode ? '更新课程失败' : '创建课程失败'
  }
)

/** Submit unless a submission is under way, which pressing Enter or clicking again would start a second time. */
function submitIfIdle() {
  if (!handleSubmit.isLoading.value && !thumbnailUploader.value?.uploading) void handleSubmit.fn()
}

async function submit() {
  const { hasError } = await form.validate()
  if (!hasError) submitIfIdle()
}
</script>

<template>
  <UIDrawer
    :radar="{ name: 'course-drawer', desc: 'Create a course project or edit its information' }"
    :visible="visible"
    :title="isEditMode ? $t({ en: 'Course info', zh: '课程信息' }) : $t({ en: 'Create course', zh: '新建课程' })"
    @update:visible="handleClose"
  >
    <UIForm :form="form" @submit="submitIfIdle">
      <UIFormItem v-if="!isEditMode" path="name" :label="$t({ en: 'Project name', zh: '项目名' })">
        <UITextInput
          v-model:value="form.value.name"
          v-radar="{ name: 'project-name-input', desc: 'Project name in the course URL' }"
        />
      </UIFormItem>
      <UIFormItem class="mt-0" path="title" :label="$t({ en: 'Title', zh: '标题' })">
        <UITextInput
          v-model:value="form.value.title"
          v-radar="{ name: 'title-input', desc: 'Input for the course title' }"
          :placeholder="$t({ en: 'Enter course title', zh: '请输入课程标题' })"
        />
      </UIFormItem>

      <UIFormItem
        v-if="'series' in action && action.series.kind === 'guided'"
        path="entrypoint"
        :label="$t({ en: 'Entrypoint', zh: '起始地址' })"
      >
        <UITextInput
          v-model:value="form.value.entrypoint"
          v-radar="{ name: 'entrypoint-input', desc: 'Starting path for the learner' }"
        />
      </UIFormItem>
      <UIFormItem path="thumbnail" :label="$t({ en: 'Thumbnail', zh: '缩略图' })">
        <ThumbnailUploader
          ref="thumbnailUploader"
          v-model:thumbnail="form.value.thumbnail"
          :fallback-url="isEditMode ? undefined : defaultProjectThumbnailUrl"
          class="h-50 w-full"
        />
      </UIFormItem>
    </UIForm>

    <template #footer>
      <UIButton type="neutral" :disabled="handleSubmit.isLoading.value" @click="handleClose">
        {{ $t({ en: 'Cancel', zh: '取消' }) }}
      </UIButton>
      <UIButton
        v-radar="{ name: 'submit-button', desc: 'Click to save the course' }"
        type="primary"
        :loading="handleSubmit.isLoading.value"
        :disabled="thumbnailUploader?.uploading"
        @click="submit"
      >
        {{ isEditMode ? $t({ en: 'Save', zh: '保存' }) : $t({ en: 'Create', zh: '创建' }) }}
      </UIButton>
    </template>
  </UIDrawer>
</template>
