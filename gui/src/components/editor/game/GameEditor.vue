<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue'
import { AssetType } from '@/apis/asset'
import { useAddAssetFromLibrary } from '@/components/asset'
import { isLocalEditor } from '@/components/asset/library/demo/library'
import AssetShareModal from '@/components/asset/library/demo/AssetShareModal.vue'
import { useModal } from '@/components/ui'
import { useMessageHandle } from '@/utils/exception'
import { followQuery } from '@/utils/query'
import { usePublishProject } from '@/components/project/game'
import { useGameEditorState } from './GameEditorStateProvider.vue'
import { CodeEditorProvider } from './spx-code-editor'
import GameEditorView from './GameEditorView.vue'

const state = useGameEditorState()
const addFromLibrary = useAddAssetFromLibrary()
const openShare = useModal(AssetShareModal)
const openLibraryLink = useMessageHandle(
  async () => {
    const params = new URLSearchParams(window.location.search)
    const asset = params.get('asset')
    if (asset) {
      const { type, source } = await openShare({ id: asset, visitor: true })
      await addFromLibrary(type, source)
    } else {
      const type = params.get('library')
      if (type === AssetType.Sprite || type === AssetType.Backdrop || type === AssetType.Sound)
        await addFromLibrary(type, 'personal')
    }
  },
  { zh: '打开素材失败', en: 'Failed to open asset' }
).fn
onMounted(() => {
  if (isLocalEditor(state.project)) void openLibraryLink()
})

const publishProject = usePublishProject()
const handlePublishProject = useMessageHandle(() => publishProject(state.project, state.editing), {
  en: 'Failed to publish project',
  zh: '发布项目失败'
}).fn

watch(
  () => state.publishRequested,
  (requested) => {
    if (!requested) return
    state.clearPublishRequest()
    handlePublishProject()
  },
  { immediate: true }
)

const codeEditorProviderRef = useTemplateRef<InstanceType<typeof CodeEditorProvider>>('codeEditorProvider')
defineExpose({ initQuery: followQuery(() => codeEditorProviderRef.value?.initQuery) })
</script>

<template>
  <CodeEditorProvider ref="codeEditorProvider">
    <GameEditorView />
  </CodeEditorProvider>
</template>
