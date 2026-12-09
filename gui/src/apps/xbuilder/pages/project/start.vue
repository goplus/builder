<script setup lang="ts">
import { Cancelled } from '@/utils/exception'
import { composeQuery, QueryMode, useQueryV2 } from '@/utils/query'
import { useRouteQueryParamStr } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { useSeries } from '@/stores/course-series'
import { useSignedIn } from '@/stores/user'
import EditorPageLayout from '@/components/common/EditorPageLayout.vue'
import { requireCourseSeries } from '@/components/tutorials/series-navigation'
import { useTutorial } from '@/components/tutorials/tutorial'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import { UIDetailedLoading, UIError } from '@/components/ui'

const props = defineProps<{ ownerInput: string; nameInput: string }>()
const tutorial = useTutorial()
const seriesID = useRouteQueryParamStr('series', '')
const signedIn = useSignedIn()
const seriesQuery = useSeries(() => seriesID.value || null, { mode: QueryMode.Snapshot })
usePageTitle(() => ({ en: 'Course', zh: '课程' }))

const query = useQueryV2({
  queryFn: async (ctx) => {
    const { reporter, signal } = ctx
    if (!signedIn.isSignedIn) {
      await signedIn.signIn()
      throw new Cancelled('redirected to sign in')
    }
    const course = { owner: props.ownerInput, name: props.nameInput }
    const series = requireCourseSeries(await composeQuery(ctx, seriesQuery))
    reporter.startAutoReport(1000, { signal })
    await tutorial.enterCourse(course, series, signal)
  },
  failureSummaryMessage: { en: 'Failed to start course', zh: '启动课程失败' }
})
</script>

<template>
  <EditorPageLayout class="h-full">
    <EditorNavbar :project="null" :state="null">
      <template #project-menu />
    </EditorNavbar>
    <main class="flex min-w-0 flex-[1_1_0] items-center justify-center">
      <UIDetailedLoading v-if="query.isLoading.value" :percentage="query.progress.value.percentage">
        <span>{{ $t(query.progress.value.desc ?? { zh: '跳转中...', en: 'Redirecting...' }) }}</span>
      </UIDetailedLoading>
      <UIError v-else-if="query.error.value != null" :retry="query.refetch">
        {{ $t(query.error.value.userMessage) }}
      </UIError>
    </main>
  </EditorPageLayout>
</template>
