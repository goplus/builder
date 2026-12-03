<script lang="ts" setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import { getNextSeriesCourse } from '../series-navigation'
import { getProject } from '@/apis/project'
import { useQuery } from '@/utils/query'
import { useSeries } from '@/stores/course-series'
import { useI18n } from '@/utils/i18n'

import { UIButton, UIError, UIImg, UILoading, UIModal, UIModalClose } from '@/components/ui'
import { useMessageHandle } from '@/utils/exception'

import { useTutorial, type CourseIdentity } from '../tutorial'
import successImg from '../success.png'

const props = defineProps<{
  visible: boolean
  course: CourseIdentity
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

const i18n = useI18n()
const router = useRouter()
const tutorial = useTutorial()
const seriesQueryRet = useSeries(() => props.course.seriesID)

const courseQuery = useQuery({
  queryKey: () => [props.course.owner, props.course.name, props.course.preview, props.course.seriesID],
  queryFn: async ({ signal }) => {
    const course = props.course
    if (course.preview != null || course.seriesID == null) return course.displayName
    return (await getProject(course.owner, course.name, signal)).displayName
  },
  failureSummaryMessage: { en: 'Failed to load course', zh: '加载课程失败' }
})
const courseCompleteMessage = computed(() => {
  const title = courseQuery.data.value
  return i18n.t({
    en: `${title} course completed`,
    zh: `${title}课程已完成`
  })
})

function handleCancel() {
  emit('cancelled')
}

function handleBrowseTutorials() {
  emit('cancelled')
  router.push('/tutorials')
}

const nextCourse = computed(() => getNextSeriesCourse(seriesQueryRet.data.value, props.course))
const { fn: handleStartNextCourse } = useMessageHandle(
  async () => {
    const next = nextCourse.value
    if (next == null || props.course.seriesID == null) return
    emit('cancelled')
    await tutorial.startCourse(next, props.course.seriesID, props.course.preview)
  },
  {
    en: 'Failed to learn next course',
    zh: '学习下一个课程失败'
  }
)
</script>

<template>
  <UIModal
    v-radar="{
      name: 'tutorial-course-success-modal',
      desc: 'Modal shown when a tutorial course is successfully completed'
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

      <UILoading v-if="courseQuery.isLoading.value || seriesQueryRet.isLoading.value" class="h-40" />
      <UIError v-else-if="courseQuery.error.value != null" :retry="courseQuery.refetch">
        {{ $t(courseQuery.error.value.userMessage) }}
      </UIError>
      <UIError v-else-if="seriesQueryRet.error.value != null" :retry="seriesQueryRet.refetch">
        {{ $t(seriesQueryRet.error.value.userMessage) }}
      </UIError>
      <div v-else class="flex flex-col items-center text-center">
        <UIImg :src="successImg" class="h-47.5 w-67.5" />

        <div class="mt-5 text-2xl">{{ $t({ en: 'Great!', zh: '太棒了!' }) }}</div>
        <div class="mt-2 text-base">{{ courseCompleteMessage }}</div>

        <div class="mt-10 w-full flex flex-col gap-5">
          <UIButton
            v-if="nextCourse != null"
            v-radar="{ name: 'course-next', desc: 'Start the next Course' }"
            size="large"
            @click="handleStartNextCourse"
          >
            {{ $t({ en: 'Learn next course', zh: '学习下一个课程' }) }}
          </UIButton>
          <UIButton
            v-radar="{ name: 'browse-courses', desc: 'Browse all courses' }"
            type="white"
            size="large"
            @click="handleBrowseTutorials"
          >
            {{ $t({ en: 'Browse all courses', zh: '浏览所有课程' }) }}
          </UIButton>
        </div>
      </div>
    </div>
  </UIModal>
</template>
