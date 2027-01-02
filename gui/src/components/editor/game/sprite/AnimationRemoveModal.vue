<template>
  <UIFormDialog
    :radar="{ name: 'animation-remove-modal', desc: 'Modal for removing animations' }"
    style="width: 560px"
    :title="$t({ en: 'Remove animation', zh: '删除动画' })"
    :visible="visible"
    @update:visible="emit('cancelled')"
  >
    <div>
      <div>
        {{
          $t({
            en: `By default, costumes used only by "${animation.name}" will be removed with it. Shared costumes will stay in the other animations.`,
            zh: `删除“${animation.name}”时，默认会一并删除仅此动画使用的造型。共用的造型会保留在其他动画中。`
          })
        }}
      </div>
      <UICheckbox v-model:checked="preserveCostumes" class="mt-5">
        {{
          $t({
            en: "Move costumes used only by this animation to the sprite's costume list",
            zh: '将仅此动画使用的造型移到精灵的造型列表中'
          })
        }}
      </UICheckbox>
    </div>
    <div class="mt-10 flex justify-end gap-xl">
      <UIButton
        v-radar="{ name: 'cancel-button', desc: 'Click to cancel removing animation' }"
        type="neutral"
        @click="emit('cancelled')"
      >
        {{ $t({ en: 'Cancel', zh: '取消' }) }}
      </UIButton>
      <UIButton
        v-radar="{ name: 'confirm-button', desc: 'Click to confirm removing animation' }"
        type="primary"
        @click="handleConfirm"
      >
        {{ $t({ en: 'Remove', zh: '删除' }) }}
      </UIButton>
    </div>
  </UIFormDialog>
</template>
<script setup lang="ts">
import { ref } from 'vue'

import type { Animation } from '@/models/game/animation'
import { UIButton, UICheckbox, UIFormDialog } from '@/components/ui'
import { useEditorState } from '@/components/editor/common/EditorStateProvider.vue'

const props = defineProps<{
  visible: boolean
  animation: Animation
}>()
const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

const { history } = useEditorState()

const preserveCostumes = ref(false)

const handleConfirm = async () => {
  const sprite = props.animation.sprite
  if (sprite == null) throw new Error('sprite not found')
  await history.doAction(
    {
      name: {
        en: `Remove animation ${props.animation.name}`,
        zh: `删除动画 ${props.animation.name}`
      }
    },
    () => {
      sprite.removeAnimation(props.animation.id, preserveCostumes.value)
    }
  )
  emit('resolved')
}
</script>
