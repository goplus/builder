<script setup lang="ts">
import { Cancelled } from '@/utils/exception'
import { useQuery } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { loadCourseForLearning } from '@/components/tutorials/series-navigation'
import { useSignedIn } from '@/stores/user'
import { useTutorial } from '@/components/tutorials/tutorial'
import EditorNavbar from '@/components/editor/navbar/EditorNavbar.vue'
import { UIDetailedLoading, UIError } from '@/components/ui'

const props = defineProps<{ ownerInput: string; nameInput: string; seriesID: string | null }>()
const signedIn = useSignedIn()
const tutorial = useTutorial()
usePageTitle(() => ({ en: 'Course', zh: '课程' }))

const query = useQuery({
  queryKey: () => [props.ownerInput, props.nameInput, props.seriesID],
  queryFn: async ({ signal }) => {
    if (!signedIn.isSignedIn) {
      await signedIn.signIn()
      throw new Cancelled('redirected to sign in')
    }

    const { course, series } = await loadCourseForLearning(props.ownerInput, props.nameInput, props.seriesID, signal)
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
