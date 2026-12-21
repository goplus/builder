<script setup lang="ts">
import type { Metadata, ProjectSerialized } from '@/models/project'
import LessonProjectDetails from '../common/LessonProjectDetails.vue'

defineProps<{ projectData: ProjectSerialized<Metadata> }>()
</script>

<template>
  <LessonProjectDetails :project-data="projectData" />
</template>
