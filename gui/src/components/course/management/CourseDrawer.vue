<script lang="ts" setup>
import { computed, onUnmounted } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import type { CourseSeries, CourseSeriesProject } from '@/apis/course-series'
import {
  ProjectType,
  Visibility,
  projectNameMaxLength,
  projectDisplayNameMaxLength,
  updateProject
} from '@/apis/project'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { saveFiles } from '@/models/common/cloud'
import { useUpdateCourseSeries } from '@/stores/course-series'
import { createStarterCourseFiles } from '@/components/course-editor/starter'
import { createDefaultProject } from '@/components/project/default-project'
import { UIButton, UIDrawer, UIForm, UIFormItem, UITextInput, useForm, useMessage } from '@/components/ui'
import ThumbnailUploader from './ThumbnailUploader.vue'
import { CourseCreation } from './course-creation'
import { useDrawerFormChanges } from './drawer-form'

const props = defineProps<{
  visible: boolean
  /** The course to edit, or null to create one. */
  course: CourseSeriesProject | null
  /** The series the course is in, or is created in. */
  series: CourseSeries
  /** The unit a new course is created in, in a series divided into units; the last one if not given. */
  unitID?: string | null
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [course: Pick<CourseSeriesProject, 'owner' | 'name'>]
}>()

const i18n = useI18n()
const m = useMessage()

const isEditMode = computed(() => props.course != null)

const form = useForm({
  name: [
    props.course?.name ?? '',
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
      if (!value.startsWith('/')) return i18n.t({ en: 'Entrypoint must start with /', zh: '起始地址必须以 / 开头' })
      return null
    }
  ],
  title: [
    props.course?.displayName || props.course?.name || '',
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
  thumbnail: [
    props.course?.thumbnail ?? '',
    (v: string) => {
      if (v === '') return i18n.t({ en: 'Please upload a thumbnail', zh: '请上传缩略图' })
      return null
    }
  ]
})

const { confirmDiscard } = useDrawerFormChanges(() => form.value)

// Outlives a failed submit, so submitting again finishes what is left instead of creating a second course.
const creation = new CourseCreation(props.series.id, useUpdateCourseSeries(), props.unitID ?? null)
// A course created but not added to the series would be in no series, so it does not outlive the drawer.
onUnmounted(() => creation.abandon())

async function buildStarterContent() {
  if (props.series.kind === 'guided') {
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
    if (props.course != null) {
      const updated = await m.withLoading(
        updateProject(props.course.owner, props.course.name, { displayName: title, thumbnail }),
        i18n.t({ en: 'Updating course', zh: '更新课程中' })
      )
      m.success(i18n.t({ en: 'Course updated', zh: '课程已更新' }))
      emit('resolved', updated)
      return
    }
    const { course } = await m.withLoading(
      creation.run(async () => ({
        type: props.series.kind === 'guided' ? ProjectType.GuidedCourse : ProjectType.PlaygroundCourse,
        visibility: Visibility.Private,
        name,
        displayName: title,
        thumbnail,
        files: await buildStarterContent()
      })),
      i18n.t({ en: 'Creating course', zh: '创建课程中' })
    )
    m.success(i18n.t({ en: 'Course created', zh: '课程已创建' }))
    emit('resolved', course)
  },
  {
    en: isEditMode.value ? 'Failed to update course' : 'Failed to create course',
    zh: isEditMode.value ? '更新课程失败' : '创建课程失败'
  }
)

/** Submit unless a submission is under way, which pressing Enter or clicking again would start a second time. */
function submitIfIdle() {
  if (!handleSubmit.isLoading.value) void handleSubmit.fn()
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
        v-if="!isEditMode && series.kind === 'guided'"
        path="entrypoint"
        :label="$t({ en: 'Entrypoint', zh: '起始地址' })"
      >
        <UITextInput
          v-model:value="form.value.entrypoint"
          v-radar="{ name: 'entrypoint-input', desc: 'Starting path for the learner' }"
        />
      </UIFormItem>
      <UIFormItem path="thumbnail" :label="$t({ en: 'Thumbnail', zh: '缩略图' })">
        <ThumbnailUploader v-model:thumbnail="form.value.thumbnail" class="h-50 w-full" />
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
        @click="submit"
      >
        {{ isEditMode ? $t({ en: 'Save', zh: '保存' }) : $t({ en: 'Create', zh: '创建' }) }}
      </UIButton>
    </template>
  </UIDrawer>
</template>
