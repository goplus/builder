<script setup lang="ts">
import { Cancelled } from '@/utils/exception'
import { composeQuery, QueryMode, useQueryV2 } from '@/utils/query'
import { useRouteQueryParamStr } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { useCourse } from '@/stores/course'
import { useSignedIn } from '@/stores/user'
import EditorPageLayout from '@/components/common/EditorPageLayout.vue'
import { requireCourse } from '@/components/tutorials/lesson-navigation'
import { useTutorial } from '@/components/tutorials/tutorial'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import { UIDetailedLoading, UIError } from '@/components/ui'

const props = defineProps<{ ownerInput: string; nameInput: string }>()
const tutorial = useTutorial()
const courseID = useRouteQueryParamStr('course', '')
const signedIn = useSignedIn()
const courseQuery = useCourse(() => courseID.value || null, { mode: QueryMode.Snapshot })
usePageTitle(() => ({ en: 'Lesson', zh: '学习' }))

const query = useQueryV2({
  queryFn: async (ctx) => {
    const { reporter, signal } = ctx
    if (!signedIn.isSignedIn) {
      await signedIn.signIn()
      throw new Cancelled('redirected to sign in')
    }
    const lesson = { owner: props.ownerInput, name: props.nameInput }
    const course = requireCourse(await composeQuery(ctx, courseQuery))
    reporter.startAutoReport(1000, { signal })
    await tutorial.enterLesson(lesson, course, signal)
  },
  failureSummaryMessage: { en: 'Failed to start lesson', zh: '无法开始这节课' }
})
</script>

<template>
  <EditorPageLayout class="h-full">
    <EditorNavbar :project="null" :context="null">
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
