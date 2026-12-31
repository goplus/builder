<script setup lang="ts">
import { watch } from 'vue'
import { useRouter } from 'vue-router'
import { isSameProjectIdentifier, type ProjectIdentifier } from '@/utils/project-route'
import { composeQuery, useQueryV2 } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { ProjectType, recordProjectView } from '@/apis/project'
import { useCloudStorage } from '@/stores/cloud'
import { useSignedIn, useUser } from '@/stores/user'
import { UIError } from '@/components/ui'
import { getProjectPageRoute } from '@/apps/xbuilder/router'

const props = defineProps<{
  ownerInput: string
  nameInput: string
}>()

const router = useRouter()
const signedIn = useSignedIn()
const cloudStorage = useCloudStorage()
const cloudRecordQuery = useQueryV2({
  queryFn: ({ signal }) => cloudStorage.open(props.ownerInput, props.nameInput, signal),
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})

function syncProjectRoute(project: ProjectIdentifier) {
  if (isSameProjectIdentifier(project, { owner: props.ownerInput, name: props.nameInput })) return
  const { query, hash } = router.currentRoute.value
  return router.replace({ path: getProjectPageRoute(project.owner, project.name), query, hash })
}

const cloudRecord = cloudRecordQuery.data
watch(cloudRecord, (record) => {
  const project = record?.data
  if (project == null || syncProjectRoute(project) != null) return
  if (signedIn.isSignedIn) recordProjectView(project.owner, project.name)
})

const { data: ownerInfo } = useUser(() => props.ownerInput)
usePageTitle(() => {
  if (ownerInfo.value == null || cloudRecord.value == null) return null
  const title = cloudRecord.value.data.displayName
  const author = ownerInfo.value.displayName
  return [
    { en: title, zh: title },
    { en: author, zh: author }
  ]
})

async function getProjectDetailsComponent(type: ProjectType) {
  switch (type) {
    case ProjectType.Game:
      return (await import('@/components/project/game/GameProjectDetails.vue')).default
    case ProjectType.GuidedLesson:
      return (await import('@/components/project/guided-lesson/GuidedLessonProjectDetails.vue')).default
    case ProjectType.PlaygroundLesson:
      return (await import('@/components/project/playground-lesson/PlaygroundLessonProjectDetails.vue')).default
    default:
      throw new Error(`Unsupported project type: ${type}`)
  }
}

const detailsComponentQuery = useQueryV2({
  queryFn: async (ctx) => {
    const record = await composeQuery(ctx, cloudRecordQuery)
    return getProjectDetailsComponent(record.data.type)
  },
  failureSummaryMessage: { en: 'Failed to load project details', zh: '加载项目详情失败' }
})
const { data: detailsComponent, isLoading, error } = detailsComponentQuery
</script>

<template>
  <div
    v-if="isLoading || error != null"
    class="flex min-h-full shrink-0 items-center justify-center bg-grey-300"
    :role="error != null ? 'alert' : 'status'"
    :aria-label="error == null ? $t({ en: 'Loading project details', zh: '加载项目详情中' }) : undefined"
  >
    <UIError v-if="error != null" :retry="() => detailsComponentQuery.refetch({ failedOnly: true })">
      {{ $t(error.userMessage) }}
    </UIError>
  </div>
  <component
    :is="detailsComponent"
    v-else-if="cloudRecord != null && detailsComponent != null"
    :cloud-record="cloudRecord"
  />
</template>
