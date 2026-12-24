<script setup lang="ts">
import type { CloudProjectData } from '@/models/common/cloud'
import LessonProjectDetails from '../common/LessonProjectDetails.vue'

defineProps<{ projectData: CloudProjectData }>()
</script>

<template>
  <LessonProjectDetails :project-data="projectData" />
</template>
