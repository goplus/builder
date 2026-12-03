<script setup lang="ts">
import { Cancelled } from '@/utils/exception'
import { composeQuery, QueryMode, useQuery } from '@/utils/query'
import { useRouteQueryParamStr } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { loadCourseForLearning } from '@/components/tutorials/series-navigation'
import { useSeries } from '@/stores/course-series'
import { useSignedIn } from '@/stores/user'
import { useTutorial } from '@/components/tutorials/tutorial'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import { UIDetailedLoading, UIError } from '@/components/ui'

const props = defineProps<{ ownerInput: string; nameInput: string }>()
const tutorial = useTutorial()
const signedIn = useSignedIn()
const seriesID = useRouteQueryParamStr('series', '')
const seriesSnapshot = useSeries(() => (signedIn.isSignedIn ? seriesID.value || null : null), {
  mode: QueryMode.Snapshot
})
usePageTitle(() => ({ en: 'Course', zh: '课程' }))

const query = useQuery({
  queryKey: () => [props.ownerInput, props.nameInput, seriesID.value],
  queryFn: async (ctx) => {
    const { signal } = ctx
    if (!signedIn.isSignedIn) {
      await signedIn.signIn()
      throw new Cancelled('redirected to sign in')
    }

    const { course, series } = await loadCourseForLearning(
      props.ownerInput,
      props.nameInput,
      composeQuery(ctx, seriesSnapshot),
      signal
    )
    await tutorial.enterCourse(course, series?.id ?? null, signal)
  },
  failureSummaryMessage: { en: 'Failed to start course', zh: '启动课程失败' }
})
</script>

<template>
  <section class="h-full w-full flex flex-col bg-grey-300">
    <header class="flex-none">
      <EditorNavbar :project="null" :state="null">
        <template #project-menu />
      </EditorNavbar>
    </header>
    <main class="flex-[1_1_0] flex items-center justify-center">
      <UIDetailedLoading v-if="query.isLoading.value" :percentage="query.progress.value.percentage">
        <span>{{ $t(query.progress.value.desc ?? { zh: '跳转中...', en: 'Redirecting...' }) }}</span>
      </UIDetailedLoading>
      <UIError v-else-if="query.error.value != null" :retry="query.refetch">
        {{ $t(query.error.value.userMessage) }}
      </UIError>
    </main>
  </section>
</template>
