<script setup lang="ts">
import { computed } from 'vue'
import type { CloudRecord } from '@/models/common/cloud/storage'
import { UIMenuItem } from '@/components/ui'
import { getProjectPageRoute } from '@/apps/xbuilder/router'
import projectPageIcon from './icons/project-page.svg'

const props = defineProps<{ cloudRecord: CloudRecord }>()
const url = computed(() => {
  const { owner, name } = props.cloudRecord.data
  return owner == null || name == null ? null : getProjectPageRoute(owner, name)
})

function openProjectDetails() {
  if (url.value != null) window.open(url.value)
}
</script>

<template>
  <UIMenuItem
    v-if="url != null"
    v-radar="{ name: 'project-page-link', desc: 'Open the project page in a new tab' }"
    @click="openProjectDetails"
  >
    <template #icon><img :src="projectPageIcon" alt="" /></template>
    {{ $t({ en: 'Open project page', zh: '打开项目主页' }) }}
  </UIMenuItem>
</template>
