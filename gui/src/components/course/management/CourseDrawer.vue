<script lang="ts" setup>
/**
 * Create a course, or edit its title, thumbnail and description. A new course starts empty: lessons are created
 * in it from its page. Its order is decided by where it is dragged among the course.
 */
import { computed } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import type { CourseKind } from '@/apis/course'
import { addCourse, courseDescriptionMaxLength, courseTitleMaxLength, type Course } from '@/apis/course'
import { createFileWithUniversalUrl, saveFile } from '@/models/common/cloud/file'
import type { File } from '@/models/common/file'
import { useUpdateCourse } from '@/stores/course'
import {
  UIButton,
  UIModalDrawer,
  UIForm,
  UIFormItem,
  UIRadio,
  UIRadioGroup,
  UITextInput,
  useForm,
  useMessage
} from '@/components/ui'
import ThumbnailUploader from './ThumbnailUploader.vue'
import { courseKindNames } from './kind'

const props = defineProps<{
  visible: boolean
  /** The course to edit, or null to create one. */
  course: Course | null
  /** The kind first chosen for a new course. */
  kind: CourseKind
  /** The `order` for a new course. */
  order: number
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [course: Course]
}>()

const i18n = useI18n()
const m = useMessage()
const updateCourse = useUpdateCourse()

const isEditMode = computed(() => props.course != null)

const thumbnailUrl = props.course?.thumbnail ?? ''
const initialThumbnail = thumbnailUrl === '' ? null : createFileWithUniversalUrl(thumbnailUrl)

const form = useForm({
  kind: [props.course?.kind ?? props.kind],
  title: [
    props.course?.title ?? '',
    (v: string) => {
      if (v === '') return i18n.t({ en: 'Please enter a course title', zh: '请输入课程标题' })
      if (v.length > courseTitleMaxLength)
        return i18n.t({
          en: `Title too long (max ${courseTitleMaxLength} chars)`,
          zh: `标题过长（最多 ${courseTitleMaxLength} 字符）`
        })
      return null
    }
  ],
  thumbnail: [
    initialThumbnail,
    (v: File | null) => {
      if (v == null) return i18n.t({ en: 'Please upload a cover image', zh: '请上传封面' })
      return null
    }
  ],
  description: [
    props.course?.description ?? '',
    (v: string) => {
      if (v.length > courseDescriptionMaxLength)
        return i18n.t({
          en: `Description too long (max ${courseDescriptionMaxLength} chars)`,
          zh: `描述过长（最多 ${courseDescriptionMaxLength} 字符）`
        })
      return null
    }
  ]
})

function handleClose() {
  // A save under way goes on after the drawer closes, and the page would not take in what it saved.
  if (handleSubmit.isLoading.value) return
  emit('cancelled')
}

const handleSubmit = useMessageHandle(
  async () => {
    const { kind, title, thumbnail: file, description } = form.value
    if (file == null) return
    const thumbnail = await saveFile(file)
    if (props.course != null) {
      const updated = await m.withLoading(
        updateCourse(props.course.id, { title, thumbnail, description }),
        i18n.t({ en: 'Updating course', zh: '正在更新课程' })
      )
      m.success(i18n.t({ en: 'Course updated', zh: '课程已更新' }))
      emit('resolved', updated)
      return
    }
    const created = await m.withLoading(
      addCourse({ kind, title, thumbnail, description, order: props.order, lessons: [] }),
      i18n.t({ en: 'Creating course', zh: '正在创建课程' })
    )
    m.success(i18n.t({ en: 'Course created', zh: '课程已创建' }))
    emit('resolved', created)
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
  <UIModalDrawer
    :radar="{ name: 'course-drawer', desc: 'Drawer for creating or editing a course' }"
    :visible="visible"
    :title="isEditMode ? $t({ en: 'Edit course', zh: '编辑课程' }) : $t({ en: 'Create course', zh: '新建课程' })"
    @update:visible="handleClose"
  >
    <UIForm :form="form" @submit="submitIfIdle">
      <UIFormItem class="mt-0" path="kind" :label="$t({ en: 'Kind', zh: '类型' })">
        <UIRadioGroup
          v-if="!isEditMode"
          v-model:value="form.value.kind"
          v-radar="{ name: 'kind-radio-group', desc: 'Choose the kind of lessons the course holds' }"
        >
          <UIRadio value="guided">{{ $t(courseKindNames.guided) }}</UIRadio>
          <UIRadio value="playground">{{ $t(courseKindNames.playground) }}</UIRadio>
        </UIRadioGroup>
        <!-- A course holds lessons of one kind, which it keeps. -->
        <span v-else class="text-grey-800">{{ $t(courseKindNames[form.value.kind]) }}</span>
      </UIFormItem>

      <UIFormItem path="title" :label="$t({ en: 'Title', zh: '标题' })">
        <UITextInput
          v-model:value="form.value.title"
          v-radar="{ name: 'title-input', desc: 'Input for the course title' }"
          :placeholder="$t({ en: 'Enter course title', zh: '请输入课程标题' })"
        />
      </UIFormItem>

      <UIFormItem path="thumbnail" :label="$t({ en: 'Cover', zh: '封面' })">
        <ThumbnailUploader
          v-model:thumbnail="form.value.thumbnail"
          :disabled="handleSubmit.isLoading.value"
          class="h-50 w-full"
        />
      </UIFormItem>

      <UIFormItem path="description" :label="$t({ en: 'Description', zh: '描述' })">
        <UITextInput
          v-model:value="form.value.description"
          v-radar="{ name: 'description-input', desc: 'Input for the course description' }"
          type="textarea"
          :rows="4"
          :placeholder="$t({ en: 'Enter course description', zh: '请输入课程描述' })"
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
        @click="submit"
      >
        {{ isEditMode ? $t({ en: 'Save', zh: '保存' }) : $t({ en: 'Create', zh: '创建' }) }}
      </UIButton>
    </template>
  </UIModalDrawer>
</template>
