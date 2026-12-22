<script setup lang="ts">
import { useMessageHandle } from '@/utils/exception'
import type { IProject } from '@/models/project'
import { UIMenuItem } from '@/components/ui'
import { useUnpublishProject } from '@/components/project/common'
import type { Editing } from '../editing'
import makePrivateIcon from './icons/unpublish.svg'

const props = defineProps<{ project: IProject; editing: Editing }>()
const unpublishProject = useUnpublishProject()

const unpublish = useMessageHandle(
  () => unpublishProject(props.project, props.editing),
  { en: 'Failed to unpublish project', zh: '取消发布失败' },
  { en: 'Project unpublished', zh: '已取消发布' }
)

defineExpose({ isLoading: unpublish.isLoading })
</script>

<template>
  <UIMenuItem
    v-radar="{ name: 'unpublish-project-button', desc: 'Unpublish the project and make it private' }"
    :disabled="unpublish.isLoading.value"
    @click="unpublish.fn"
  >
    <template #icon><img :src="makePrivateIcon" alt="" /></template>
    {{ $t({ en: 'Unpublish project', zh: '取消发布' }) }}
  </UIMenuItem>
</template>
