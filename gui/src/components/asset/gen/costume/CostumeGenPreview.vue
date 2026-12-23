<script lang="ts" setup>
import { computed } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { CostumeGen } from '@/models/game/gen/costume-gen'
import { UIImg, UIButton, UIError } from '@/components/ui'
import { useGameEditorContext } from '@/components/editor/game/EditorContextProvider.vue'
import CostumeDetail from '@/components/editor/game/sprite/CostumeDetail.vue'
import { useRenameCostumeGen } from '../..'
import GenLoading from '../common/GenLoading.vue'
import GenPreview from '../common/GenPreview.vue'
import GenStateFailed from '../common/GenStateFailed.vue'

const props = defineProps<{
  gen: CostumeGen
}>()

const editorCtx = useGameEditorContext()
const generateState = computed(() => editorCtx.state.genState.getGenerateState(props.gen))
const finishState = computed(() => editorCtx.state.genState.getFinishState(props.gen))
const image = computed(() => editorCtx.state.genState.getMedia(props.gen))

const renameCostume = useRenameCostumeGen()
const handleRenameCostume = useMessageHandle(() => renameCostume(props.gen), {
  en: 'Failed to rename costume',
  zh: '重命名造型失败'
}).fn

const canSaveCostume = computed(() => {
  if (image.value == null || props.gen.result != null) return false
  if (imgLoading.value) return false
  return true
})

const savingCostume = computed(() => finishState.value.status === 'running')

async function handleSaveCostume() {
  await editorCtx.state.genState.finish(props.gen)
}

function handleSaveErrorBack() {
  editorCtx.state.genState.resetFinishState(props.gen)
}

const [imgSrc, imgLoading] = useRenderableImageUrl(() => image.value)
</script>

<template>
  <GenPreview v-if="gen.result == null" class="absolute inset-0" :name="gen.name" @rename="handleRenameCostume">
    <template v-if="canSaveCostume" #ops>
      <UIButton type="green" :loading="savingCostume" @click="handleSaveCostume">{{
        $t({ en: 'Save costume', zh: '保存造型' })
      }}</UIButton>
    </template>
    <GenLoading v-if="generateState.status === 'running'">
      {{ $t({ en: 'Generating a costume...', zh: '正在生成造型...' }) }}
    </GenLoading>
    <GenStateFailed v-else-if="generateState.status === 'failed'" :state-failed="generateState" />
    <GenLoading v-else-if="imgLoading">
      {{ $t({ en: 'Loading image...', zh: '正在加载图片...' }) }}
    </GenLoading>
    <div v-else class="relative flex-[1_1_0] overflow-hidden rounded-sm w-full bg-white">
      <UIImg v-if="image != null" class="h-full w-full" :src="imgSrc" :loading="imgLoading" />
      <div v-else class="relative flex h-full w-full items-center justify-center text-hint-2">
        {{
          $t({
            en: 'Describe what you want, then click "Generate".',
            zh: '描述你想要的效果，然后点击“生成”。'
          })
        }}
      </div>
      <GenLoading v-if="finishState.status === 'running'" cover>
        {{ $t({ en: 'Saving costume...', zh: '正在保存造型...' }) }}
      </GenLoading>
      <UIError v-else-if="finishState.status === 'failed'" cover :retry="handleSaveCostume" :back="handleSaveErrorBack">
        {{ $t(finishState.error.userMessage) }}
      </UIError>
    </div>
  </GenPreview>
  <CostumeDetail v-else :style="{ background: 'transparent' }" :costume="gen.result" @rename="handleRenameCostume" />
</template>
