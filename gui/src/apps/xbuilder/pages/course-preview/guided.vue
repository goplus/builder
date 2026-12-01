<script setup lang="ts">
import { getCourseSeries } from '@/apis/course-series'
import { assertCourseInSeries } from '@/components/tutorials/series-navigation'
import { useQuery } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { useSignedIn } from '@/stores/user'
import { takeGuidedDraftPreview } from '@/components/course-editor/preview'
import { useGuidedTutorial } from '@/components/tutorials/guided/guided-tutorial'
import { UIDetailedLoading, UIError } from '@/components/ui'

const signedIn = useSignedIn()
const tutorial = useGuidedTutorial()
usePageTitle({ en: 'Course preview', zh: '课程预览' })

let snapshot: ReturnType<typeof takeGuidedDraftPreview> | null = null
const preview = useQuery({
  queryKey: [],
  queryFn: async ({ signal }) => {
    const user = await signedIn.getUser({ signal })
    signal.throwIfAborted()
    if (snapshot == null || snapshot.owner !== user?.username) snapshot = takeGuidedDraftPreview(user?.username ?? null)
    if (snapshot.seriesID != null) {
      const series = await getCourseSeries(snapshot.seriesID, signal)
      signal.throwIfAborted()
      assertCourseInSeries(series, snapshot.id)
    }
    await tutorial.previewCourse(snapshot)
  },
  failureSummaryMessage: { en: 'Failed to start preview', zh: '启动预览失败' }
})
</script>

<template>
  <main class="flex h-full items-center justify-center">
    <UIError v-if="preview.error.value != null" :retry="preview.refetch">{{
      $t(preview.error.value.userMessage)
    }}</UIError>
    <UIDetailedLoading v-else :percentage="preview.progress.value.percentage">
      {{ $t({ en: 'Opening course preview...', zh: '正在打开课程预览...' }) }}
    </UIDetailedLoading>
  </main>
</template>
