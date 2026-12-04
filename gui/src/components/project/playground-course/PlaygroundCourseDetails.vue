<script setup lang="ts">
import type { Metadata, ProjectSerialized } from '@/models/project'
import CourseDetails from '../common/CourseDetails.vue'

defineProps<{ projectData: ProjectSerialized<Metadata> }>()
</script>

<template>
  <CourseDetails :metadata="projectData.metadata" />
</template>
