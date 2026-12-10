<template>
  <EditorList
    v-radar="{ name: 'animations-management', desc: 'Managing animations of current sprite' }"
    resource-type="animation"
    :sortable="{ list: sprite.animations }"
    @sorted="handleSorted"
  >
    <AnimationItem
      v-for="animation in sprite.animations"
      :key="animation.id"
      :sprite="sprite"
      :animation="animation"
      :selectable="{ selected: state.selected?.id === animation.id }"
      operable
      @click="state.select(animation.id)"
    />
    <template v-if="state.gens.length > 0" #gens>
      <AnimationGenItem
        v-for="item in state.gens"
        :key="item.id"
        :gen="item.gen"
        :active="state.selectedGen === item"
        @click="state.select(item.id)"
        @rename="handleRenameGen.fn(item.gen)"
        @remove="editorCtx.state.genState.spriteResources.remove(item)"
      />
    </template>
    <template #add-options>
      <UIMenu>
        <UIMenuItem
          v-radar="{ name: 'group-costumes-option', desc: 'Click to group costumes as animation' }"
          @click="handleGroupCostumes"
          >{{ $t({ en: 'Group costumes as animation', zh: '将造型合并为动画' }) }}</UIMenuItem
        >
        <UIMenuItem
          v-radar="{ name: 'generate-animation', desc: 'Generate an animation with AI' }"
          @click="handleAddGen.fn"
          >{{ $t({ en: 'Generate with AI', zh: '使用 AI 生成' }) }}</UIMenuItem
        >
      </UIMenu>
    </template>
    <template #detail>
      <SpriteResourceGenDetail v-if="state.selectedGen != null" :key="state.selectedGen.id" :item="state.selectedGen" />
      <AnimationDetail
        v-else-if="state.selected != null"
        :animation="state.selected"
        @rename="handleRename(state.selected)"
      />
      <UIEmpty v-else size="large">{{ $t({ en: 'Click + to add an animation', zh: '点击 + 添加动画' }) }}</UIEmpty>
    </template>
  </EditorList>
</template>

<script lang="ts">
export class AnimationsEditorState {
  constructor(
    private getSprite: () => Sprite | null,
    private spriteResources: SpriteResourceGens
  ) {
    this.selectedIdRef = ref(this.animations[0]?.id ?? this.gens[0]?.id ?? null)
  }

  private selectedIdRef: Ref<string | null>

  // A history restore can briefly remove the selected item before its generation is restored.
  private target = computed(() => {
    const id = this.selectedIdRef.value
    return (
      this.animations.find((a) => a.id === id) ??
      this.gens.find((g) => g.id === id) ??
      this.animations[0] ??
      this.gens[0] ??
      null
    )
  })

  private get animations() {
    return this.getSprite()?.animations ?? []
  }

  get gens() {
    return this.spriteResources.gensFor(this.getSprite(), AnimationGen)
  }

  get selectedGen() {
    const target = this.target.value
    return target instanceof Animation ? null : target
  }

  /** The currently selected animation */
  get selected() {
    const target = this.target.value
    return target instanceof Animation ? target : null
  }
  /** Select a target (by ID) */
  select(id: string | null) {
    this.selectedIdRef.value = id
  }
  /** Select a target (by name) */
  selectByName(name: string): void {
    const animation = this.animations.find((animation) => animation.name === name)
    if (animation == null) {
      capture(new Error(`Animation with name "${name}" not found`))
      return
    }
    this.select(animation.id)
  }
  /** Select a target (by specifying route path) */
  selectByRoute(path: PathSegments) {
    const [name, rest] = shiftPath(path)
    if (name === 'gens' && rest.length === 1) {
      const item = this.gens.find((g) => g.id === rest[0])
      if (item != null) this.select(item.id)
    } else if (name != null) {
      this.selectByName(name)
    }
  }
  /** Get route path for the current selection */
  getRoute(): PathSegments {
    if (this.selectedGen != null) return ['gens', this.selectedGen.id]
    if (this.selected == null) return []
    return [this.selected.name]
  }
}
</script>

<script setup lang="ts">
import { computed, ref, type Ref } from 'vue'
import { capture, useMessageHandle } from '@/utils/exception'
import { shiftPath, type PathSegments } from '@/utils/route'
import { useEnsureSignedIn } from '@/utils/user'
import { Animation } from '@/models/game/animation'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import type { Sprite } from '@/models/game/sprite'
import { UIEmpty, UIMenu, UIMenuItem } from '@/components/ui'
import { useAddAnimationByGroupingCostumes, useRenameAnimation, useRenameAnimationGen } from '@/components/asset'
import AnimationGenItem from '@/components/asset/gen/animation/AnimationGenItem.vue'
import { useEditorCtx } from '../EditorContextProvider.vue'
import EditorList from '../common/EditorList.vue'
import type { SpriteResourceGens } from '../sprite-resource-gens'
import AnimationDetail from './AnimationDetail.vue'
import AnimationItem from './AnimationItem.vue'
import SpriteResourceGenDetail from './SpriteResourceGenDetail.vue'

const props = defineProps<{
  sprite: Sprite
  state: AnimationsEditorState
}>()

const editorCtx = useEditorCtx()
const ensureSignedIn = useEnsureSignedIn()
const handleAddGen = useMessageHandle(
  async () => {
    await ensureSignedIn()
    const item = editorCtx.state.genState.spriteResources.addAnimation(props.sprite)
    props.state.select(item.id)
  },
  { en: 'Failed to add animation', zh: '添加动画失败' }
)
const handleRenameGen = useMessageHandle(useRenameAnimationGen(), {
  en: 'Failed to rename animation',
  zh: '重命名动画失败'
})

const addAnimationByGroupingCostumes = useAddAnimationByGroupingCostumes()

const handleGroupCostumes = useMessageHandle(
  async () => {
    const animation = await addAnimationByGroupingCostumes(editorCtx.project, props.sprite)
    props.state.select(animation.id)
  },
  {
    en: 'Failed to group costumes as animation',
    zh: '将造型合并为动画失败'
  }
).fn

const handleSorted = useMessageHandle(
  async (oldIdx: number, newIdx: number) => {
    const action = { name: { en: 'Update animation order', zh: '更新动画顺序' } }
    await editorCtx.state.history.doAction(action, () => props.sprite.moveAnimation(oldIdx, newIdx))
  },
  {
    en: 'Failed to update animation order',
    zh: '更新动画顺序失败'
  }
).fn

const renameAnimation = useRenameAnimation()
const handleRename = useMessageHandle(renameAnimation, {
  en: 'Rename animation failed',
  zh: '重命名动画失败'
}).fn
</script>
