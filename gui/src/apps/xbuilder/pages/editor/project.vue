<script setup lang="ts">
import { DefaultException } from '@/utils/exception'
import { useQuery } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import { ProjectType } from '@/apis/project'
import { cloudHelpers } from '@/models/common/cloud'
import { useSignedIn } from '@/stores/user'
import { useGuidedTutorial } from '@/components/tutorials/guided/guided-tutorial'
import { UIDetailedLoading, UIError } from '@/components/ui'

const props = defineProps<{
  ownerNameInput: string
  projectNameInput: string
  inEditorPath: string | string[]
}>()

const signedIn = useSignedIn()
const guided = useGuidedTutorial()
const { data, error, isLoading, progress, refetch } = useQuery({
  queryKey: () => [props.ownerNameInput, props.projectNameInput],
  queryFn: async ({ reporter, signal }) => {
    reporter.startAutoReport(1000, { signal })
    const cloudData = await cloudHelpers.load(
      props.ownerNameInput,
      props.projectNameInput,
      (project) => {
        if (guided.previewTitle != null) {
          if (project.type === ProjectType.Game) return true
          throw new DefaultException({
            en: 'A guided preview cannot open a course for editing',
            zh: '引导式课程预览中无法编辑课程'
          })
        }
        return project.type === ProjectType.Game && signedIn.username !== project.owner
      },
      signal
    )
    const { default: editor } =
      cloudData.metadata.type === ProjectType.Game
        ? await import('@/components/editor/GameEditor.vue')
        : await import('@/components/course-editor/CourseProjectEditorLoader.vue')
    return { editor, cloudData }
  },
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})

useRegisterLoading(() => isLoading.value || error.value != null)
</script>

<template>
  <section v-if="isLoading || error != null" class="flex min-h-full items-center justify-center">
    <UIDetailedLoading v-if="isLoading" :percentage="progress.percentage">
      {{ $t({ en: 'Loading project...', zh: '加载项目中...' }) }}
    </UIDetailedLoading>
    <UIError v-else-if="error != null" :retry="refetch">{{ $t(error.userMessage) }}</UIError>
  </section>
  <component :is="data.editor" v-else-if="data != null" v-bind="props" :cloud-data="data.cloudData" />
</template>
