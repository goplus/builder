<script setup lang="ts">
import { computed } from 'vue'
import { capture } from '@/utils/exception'
import { Animation } from '@/models/game/animation'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import { Sound } from '@/models/game/sound'
import { Sprite } from '@/models/game/sprite'
import { isWidget } from '@/models/game/widget'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import AnimationItem from '@/components/editor/game/sprite/AnimationItem.vue'
import CostumeItem from '@/components/editor/game/sprite/CostumeItem.vue'
import SoundItem from '@/components/editor/game/stage/sound/SoundItem.vue'
import SpriteItem from '@/components/editor/game/sprite/SpriteItem.vue'
import BackdropItem from '@/components/editor/game/stage/backdrop/BackdropItem.vue'
import WidgetItem from '@/components/editor/game/stage/widget/WidgetItem.vue'
import type { ResourceIdentifier } from '@/components/xgo-code-editor'
import { getResourceModel, getResourceNameWithType } from '../../common'

const props = withDefaults(
  defineProps<{
    resource: ResourceIdentifier
    selectable?: false | { selected: boolean }
    autoplay?: boolean
  }>(),
  {
    selectable: false,
    autoplay: false
  }
)

const editorState = useGameEditorState()
const model = computed(() => getResourceModel(editorState.project, props.resource))
const name = computed(() => {
  try {
    return getResourceNameWithType(props.resource.uri).name
  } catch (err) {
    capture(err, `Failed to resolve resource URI: ${props.resource.uri}`)
    return props.resource.uri
  }
})
</script>

<template>
  <AnimationItem v-if="model instanceof Animation" :animation="model" :selectable="selectable" :autoplay="autoplay" />
  <BackdropItem v-else-if="model instanceof Backdrop" :backdrop="model" :selectable="selectable" />
  <CostumeItem v-else-if="model instanceof Costume" :costume="model" :selectable="selectable" />
  <SoundItem v-else-if="model instanceof Sound" :sound="model" :selectable="selectable" />
  <SpriteItem v-else-if="model instanceof Sprite" :sprite="model" :selectable="selectable" :autoplay="autoplay" />
  <WidgetItem v-else-if="model != null && isWidget(model)" :widget="model" :selectable="selectable" />
  <div v-else>{{ $t({ zh: `无法显示资源“${name}”。`, en: `Can’t display this resource: ${name}` }) }}</div>
</template>
