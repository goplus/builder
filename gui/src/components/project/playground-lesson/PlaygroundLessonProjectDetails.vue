<script setup lang="ts">
import type { CloudRecord } from '@/models/common/cloud/storage'
import LessonProjectDetails from '../common/LessonProjectDetails.vue'

defineProps<{ cloudRecord: CloudRecord }>()
</script>

<template>
  <LessonProjectDetails :cloud-record="cloudRecord" />
</template>
