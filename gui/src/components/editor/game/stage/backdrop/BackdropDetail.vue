<script setup lang="ts">
import { useMessageHandle } from '@/utils/exception'
import type { Backdrop } from '@/models/game/backdrop'
import { useRenameBackdrop } from '@/components/asset'
import ImageEditWorkspace from '../../common/image-edit/ImageEditWorkspace.vue'

const props = defineProps<{
  backdrop: Backdrop
}>()

const renameBackdrop = useRenameBackdrop()
const handleRename = useMessageHandle(() => renameBackdrop(props.backdrop), {
  en: 'Failed to rename backdrop',
  zh: '重命名背景失败'
}).fn
</script>

<template>
  <ImageEditWorkspace resource-type="backdrop" :target="backdrop" @rename="handleRename" />
</template>
