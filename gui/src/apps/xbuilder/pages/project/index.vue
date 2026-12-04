<script setup lang="ts">
import { computed, defineAsyncComponent, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuery } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { ProjectType, recordProjectView } from '@/apis/project'
import { cloudHelpers } from '@/models/common/cloud'
import { useSignedIn, useUser } from '@/stores/user'
import { getProjectPageRoute } from '@/apps/xbuilder/router'
import { UIError, UILoading } from '@/components/ui'
import GuidedCourseDetails from '@/components/project/guided-course/GuidedCourseDetails.vue'
import PlaygroundCourseDetails from '@/components/project/playground-course/PlaygroundCourseDetails.vue'

const GameDetails = defineAsyncComponent(() => import('@/components/project/game/GameDetails.vue'))

const props = defineProps<{
  ownerInput: string
  nameInput: string
}>()

const router = useRouter()
const route = useRoute()
const signedIn = useSignedIn()
const { data, isLoading, error, refetch } = useQuery({
  queryFn: ({ signal }) => cloudHelpers.load(props.ownerInput, props.nameInput, true, signal),
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})

const metadata = computed(() => data.value?.metadata)
watch(metadata, (project) => {
  if (project == null) return
  if (project.owner !== props.ownerInput || project.name !== props.nameInput) {
    router.replace({ path: getProjectPageRoute(project.owner, project.name), query: route.query, hash: route.hash })
    return
  }
  if (signedIn.isSignedIn) recordProjectView(project.owner, project.name)
})

const { data: ownerInfo } = useUser(() => props.ownerInput)
usePageTitle(() => {
  if (ownerInfo.value == null || metadata.value == null) return null
  const title = metadata.value.displayName
  const author = ownerInfo.value.displayName
  return [
    { en: title, zh: title },
    { en: author, zh: author }
  ]
})
</script>

<template>
  <UILoading v-if="isLoading" />
  <UIError v-else-if="error != null" :retry="refetch">{{ $t(error.userMessage) }}</UIError>
  <template v-else-if="data != null">
    <GameDetails v-if="data.metadata.type === ProjectType.Game" :project-data="data" :reload="refetch" />
    <GuidedCourseDetails v-else-if="data.metadata.type === ProjectType.GuidedCourse" :project-data="data" />
    <PlaygroundCourseDetails v-else :project-data="data" />
  </template>
</template>
