<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { getProjectEditorRouteParams, type ProjectIdentifier } from '@/utils/project-route'
import { useQuery } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import { ProjectType } from '@/apis/project'
import { cloudHelpers, getPublishedContent } from '@/models/common/cloud'
import { useSignedIn } from '@/stores/user'
import { UIDetailedLoading, UIError } from '@/components/ui'

const props = defineProps<{
  ownerNameInput: string
  projectNameInput: string
  inEditorPath: string | string[]
}>()

const router = useRouter()
const signedIn = useSignedIn()
const { data, error, isLoading, progress, refetch } = useQuery({
  queryKey: () => [props.ownerNameInput, props.projectNameInput, signedIn.username],
  queryFn: async ({ reporter, signal }) => {
    reporter.startAutoReport(1000, { signal })
    let loadedPublished = false
    const cloudData = await cloudHelpers.load(
      props.ownerNameInput,
      props.projectNameInput,
      (project) => {
        const preferPublished = signedIn.username !== project.owner
        loadedPublished = preferPublished && getPublishedContent(project) != null
        return preferPublished
      },
      signal
    )
    if (cloudData.metadata.type === ProjectType.Game) {
      const { default: editor } = await import('@/components/editor/game/GameEditor.vue')
      return { editor, editorProps: { cloudData, loadedPublished } }
    }
    const { default: editor } =
      cloudData.metadata.type === ProjectType.GuidedCourse
        ? await import('@/components/editor/guided-course/GuidedCourseEditor.vue')
        : await import('@/components/editor/playground-course/PlaygroundCourseEditor.vue')
    return { editor, editorProps: { cloudData } }
  },
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})

function syncProjectRoute(project: ProjectIdentifier) {
  const { params, query, hash } = router.currentRoute.value
  if (project.owner === params.ownerNameInput && project.name === params.projectNameInput) return
  return router.replace({ params: getProjectEditorRouteParams(params, project), query, hash })
}

const canonicalAddress = computed(() => {
  const project = data.value?.editorProps.cloudData.metadata
  if (project == null || (project.owner === props.ownerNameInput && project.name === props.projectNameInput)) {
    return null
  }
  return project
})

watch(canonicalAddress, (project) => {
  if (project != null) void syncProjectRoute(project)
})

const opening = computed(() => isLoading.value || canonicalAddress.value != null)
useRegisterLoading(() => opening.value || error.value != null)
</script>

<template>
  <section v-if="opening || error != null" class="flex min-h-full items-center justify-center">
    <UIDetailedLoading v-if="opening" :percentage="progress.percentage">
      {{ $t({ en: 'Loading project...', zh: '加载项目中...' }) }}
    </UIDetailedLoading>
    <UIError v-else-if="error != null" :retry="refetch">{{ $t(error.userMessage) }}</UIError>
  </section>
  <component
    :is="data.editor"
    v-else-if="data != null"
    v-bind="{ ...props, ...data.editorProps }"
    @project-renamed="syncProjectRoute"
  />
</template>
