<script setup lang="ts">
import { useI18n } from '@/utils/i18n'
import { computedShallowReactive, useComputedDisposable } from '@/utils/utils'
import { useNetwork } from '@/utils/network'
import { useMessageHandle } from '@/utils/exception'
import { cloudHelpers } from '@/models/common/cloud'
import type { GameProject } from '@/models/game/project'
import type { Sprite } from '@/models/game/sprite'
import type { SpriteGen } from '@/models/game/gen/sprite-gen'
import { useSignedIn } from '@/stores/user'
import { UIButton } from '@/components/ui'
import type { ILocalCache } from '@/components/editor/common/editing'
import { provideLocalEditorCtx, useEditorCtx } from '@/components/editor/game/EditorContextProvider.vue'
import { EditorState } from '@/components/editor/game/editor-state'
import SpriteGenPhaseSettings from './SpriteGenPhaseSettings.vue'
import SpriteGenPhaseContent from './SpriteGenPhaseContent.vue'

const props = defineProps<{
  gen: SpriteGen
  project: GameProject
  descriptionPlaceholder?: string | null
  librarySearchEnabled?: boolean
}>()

const emit = defineEmits<{
  collapse: []
  resolved: [Sprite | SpriteGen]
}>()

const i18n = useI18n()
const prepareContent = useMessageHandle(() => props.gen.prepareContent(i18n.lang.value), {
  en: 'Failed to generate sprite content',
  zh: '生成精灵内容失败'
})
const signedIn = useSignedIn()
const { isOnline } = useNetwork()
// Local cache is not really used in sprite gen, so a dummy implementation is sufficient.
const localCache: ILocalCache = {
  load: () => Promise.reject(new Error('Not implemented')),
  save: () => Promise.reject(new Error('Not implemented')),
  clear: () => Promise.reject(new Error('Not implemented'))
}
const editorCtx = useEditorCtx()
// Override the state to avoid history operations caused by animation / costume changes within sprite gen,
// while borrowing the parent editor's genState so background tasks survive modal collapse.
// Requires `props.gen` to be persisted in `props.project.spriteGens` so the parent genState keeps its tasks active.
const editorStateInGen = useComputedDisposable(
  () =>
    new EditorState(
      props.gen.previewProject,
      isOnline,
      signedIn,
      cloudHelpers,
      localCache,
      undefined,
      editorCtx.state.genState
    )
)
const editorCtxInGen = computedShallowReactive(() => ({
  project: props.gen.previewProject,
  state: editorStateInGen.value
}))

provideLocalEditorCtx(editorCtxInGen)
</script>

<template>
  <SpriteGenPhaseSettings
    v-if="gen.isPreparePhase"
    :gen="gen"
    :description-placeholder="descriptionPlaceholder"
    :library-search-enabled="librarySearchEnabled"
    @resolved="emit('resolved', $event.sprite)"
  >
    <template #submit="{ disabled }">
      <UIButton
        v-radar="{ name: 'next', desc: 'Continue generating sprite content' }"
        type="primary"
        size="large"
        :disabled="disabled"
        :loading="prepareContent.isLoading.value"
        @click="prepareContent.fn"
      >
        {{ $t({ en: 'Next', zh: '下一步' }) }}
      </UIButton>
    </template>
  </SpriteGenPhaseSettings>
  <SpriteGenPhaseContent
    v-else
    :gen="gen"
    :project="project"
    @collapse="emit('collapse')"
    @resolved="emit('resolved', $event)"
  />
</template>
