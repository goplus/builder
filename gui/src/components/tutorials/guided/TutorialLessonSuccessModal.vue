<script lang="ts" setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import { useQuery } from '@/utils/query'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import { getProject } from '@/apis/project'
import { useCourse } from '@/stores/course'

import { UIButton, UIError, UIImg, UILoading, UIModalDialog, UIModalClose } from '@/components/ui'
import { getNextLesson } from '../lesson-navigation'

import type { LessonIdentifier } from '../tutorial'
import successImg from '../success.png'

const props = defineProps<{
  visible: boolean
  lesson: LessonIdentifier
  /**
   * UIModalProvider renders this modal outside TutorialRoot, where useTutorial() cannot access the tutorial.
   * The caller must therefore provide the startLesson implementation.
   */
  startLesson: (lesson: LessonIdentifier) => Promise<void>
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

const i18n = useI18n()
const router = useRouter()
const courseQuery = useCourse(() => props.lesson.courseID)

const lessonTitleQuery = useQuery({
  queryFn: async ({ signal }) => {
    const lesson = props.lesson
    return (await getProject(lesson.owner, lesson.name, signal)).displayName
  },
  failureSummaryMessage: { en: 'Failed to load lesson', zh: '加载这节课失败' }
})
const lessonCompleteMessage = computed(() => {
  const title = lessonTitleQuery.data.value
  return i18n.t({
    en: `${title} lesson completed`,
    zh: `${title}已完成`
  })
})

function handleCancel() {
  emit('cancelled')
}

function handleBrowseTutorials() {
  emit('cancelled')
  router.push('/tutorials')
}

const nextLesson = computed(() => getNextLesson(courseQuery.data.value, props.lesson))
const { fn: handleStartNextLesson } = useMessageHandle(
  async () => {
    const next = nextLesson.value
    if (next == null) return
    emit('cancelled')
    await props.startLesson(next)
  },
  {
    en: 'Failed to learn next lesson',
    zh: '开始下一课失败'
  }
)
</script>

<template>
  <UIModalDialog
    v-radar="{
      name: 'lesson-success-modal',
      desc: 'Modal shown when a lesson is completed'
    }"
    :visible="visible"
    size="small"
    mask-closable
    @update:visible="handleCancel"
  >
    <div class="px-5 pt-4 pb-6">
      <div class="flex justify-end">
        <UIModalClose class="close" @click="handleCancel" />
      </div>

      <UILoading v-if="lessonTitleQuery.isLoading.value || courseQuery.isLoading.value" class="h-40" />
      <UIError v-else-if="lessonTitleQuery.error.value != null" :retry="lessonTitleQuery.refetch">
        {{ $t(lessonTitleQuery.error.value.userMessage) }}
      </UIError>
      <UIError v-else-if="courseQuery.error.value != null" :retry="courseQuery.refetch">
        {{ $t(courseQuery.error.value.userMessage) }}
      </UIError>
      <div v-else class="flex flex-col items-center text-center">
        <UIImg :src="successImg" class="h-47.5 w-67.5" />

        <div class="mt-5 text-2xl">{{ $t({ en: 'Lesson Complete', zh: '本节课已完成' }) }}</div>
        <div class="mt-2 text-base">{{ lessonCompleteMessage }}</div>

        <div class="mt-10 w-full flex flex-col gap-5">
          <UIButton
            v-if="nextLesson != null"
            v-radar="{ name: 'lesson-next', desc: 'Start the next lesson' }"
            size="large"
            @click="handleStartNextLesson"
          >
            {{ $t({ en: 'Start next lesson', zh: '开始下一课' }) }}
          </UIButton>
          <UIButton
            v-radar="{ name: 'browse-courses', desc: 'Browse courses' }"
            type="white"
            size="large"
            @click="handleBrowseTutorials"
          >
            {{ $t({ en: 'Browse all courses', zh: '浏览全部课程' }) }}
          </UIButton>
        </div>
      </div>
    </div>
  </UIModalDialog>
</template>
