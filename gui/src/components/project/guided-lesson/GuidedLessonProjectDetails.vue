<script setup lang="ts">
import type { CloudProject } from '@/models/common/cloud/storage'
import LessonProjectDetails from '../common/LessonProjectDetails.vue'

defineProps<{ cloudProject: CloudProject }>()
</script>

<template>
  <LessonProjectDetails :cloud-project="cloudProject" />
</template>
