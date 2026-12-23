<script setup lang="ts">
import { provideEditorContext, type EditorContext } from './context'

const props = defineProps<{ context: EditorContext }>()
provideEditorContext(props.context)
</script>

<template><slot /></template>
