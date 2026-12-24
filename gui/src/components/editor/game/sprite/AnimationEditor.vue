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
    <template v-if="sprite.animationGens.length > 0" #gens>
      <AnimationGenItem
        v-for="gen in sprite.animationGens"
        :key="gen.id"
        :gen="gen"
        :active="state.selectedGen?.id === gen.id"
        @click="state.select(gen.id)"
        @rename="handleRenameGen.fn(gen)"
        @remove="handleRemoveGen(gen)"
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
      <SpriteContentGenDetail v-if="state.selectedGen != null" :key="state.selectedGen.id" :gen="state.selectedGen" />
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
export class AnimationsEditorState extends Disposable {
  constructor(private getSprite: () => Sprite | null) {
    super()
    this.selectedIdRef = ref(this.animations[0]?.id ?? this.gens[0]?.id ?? null)
  }

  private selectedIdRef: Ref<string | null>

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

  private get gens() {
    return this.getSprite()?.animationGens ?? []
  }

  get selectedGen() {
    const target = this.target.value
    return target instanceof AnimationGen ? target : null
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
    const animation = this.animations.find((a) => a.name === name)
    if (animation != null) {
      this.select(animation.id)
      return
    }
    const gen = this.gens.find((g) => g.name === name)
    if (gen != null) {
      this.select(gen.id)
      return
    }
    capture(new Error(`Animation with name "${name}" not found`))
  }
  /** Select a target (by specifying route path) */
  selectByRoute(path: PathSegments) {
    const [name] = shiftPath(path)
    if (name != null) this.selectByName(name)
  }
  /** Get route path for the current selection */
  getRoute(): PathSegments {
    if (this.selectedGen != null) return [this.selectedGen.name]
    if (this.selected == null) return []
    return [this.selected.name]
  }
}
</script>

<script setup lang="ts">
import { computed, ref, type Ref } from 'vue'
import { Disposable } from '@/utils/disposable'
import { capture, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { shiftPath, type PathSegments } from '@/utils/route'
import { useEnsureSignedIn } from '@/utils/user'
import { ensureValidAnimationName } from '@/models/game/common/asset-name'
import { resourceAnimationName } from '@/models/game/common/resource'
import { Animation } from '@/models/game/animation'
import { getSpriteSettings } from '@/models/game/gen/common'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import type { Sprite } from '@/models/game/sprite'
import { UIEmpty, UIMenu, UIMenuItem } from '@/components/ui'
import { useAddAnimationByGroupingCostumes, useRenameAnimation, useRenameAnimationGen } from '@/components/asset'
import AnimationGenItem from '@/components/asset/gen/animation/AnimationGenItem.vue'
import { useGameEditorState } from '../GameEditorStateProvider.vue'
import EditorList from '../common/EditorList.vue'
import AnimationDetail from './AnimationDetail.vue'
import AnimationItem from './AnimationItem.vue'
import SpriteContentGenDetail from './SpriteContentGenDetail.vue'

const props = defineProps<{
  sprite: Sprite
  state: AnimationsEditorState
}>()

const editorState = useGameEditorState()
const i18n = useI18n()
const ensureSignedIn = useEnsureSignedIn()
const handleAddGen = useMessageHandle(
  async () => {
    await ensureSignedIn()
    const { artStyle, perspective } = getSpriteSettings(props.sprite)
    const name = ensureValidAnimationName(i18n.t(resourceAnimationName) + '1', props.sprite)
    const gen = new AnimationGen({
      settings: { artStyle, perspective, name },
      referenceCostumeId: props.sprite.defaultCostume?.id
    })
    const action = { name: { en: 'Add animation', zh: '添加动画' } }
    await editorState.history.doAction(action, () => props.sprite.addAnimationGen(gen))
    props.state.select(gen.id)
  },
  { en: 'Failed to add animation', zh: '添加动画失败' }
)
const handleRenameGen = useMessageHandle(useRenameAnimationGen(), {
  en: 'Failed to rename animation',
  zh: '重命名动画失败'
})
const handleRemoveGen = useMessageHandle(
  async (gen: AnimationGen) => {
    const action = { name: { en: 'Remove animation', zh: '删除动画' } }
    await editorState.history.doAction(action, () => {
      void editorState.genState.cancel(gen)
      props.sprite.removeAnimationGen(gen.id)
    })
  },
  { en: 'Failed to remove animation', zh: '删除动画失败' }
).fn

const addAnimationByGroupingCostumes = useAddAnimationByGroupingCostumes()

const handleGroupCostumes = useMessageHandle(
  async () => {
    const animation = await addAnimationByGroupingCostumes(editorState.project, props.sprite)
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
    await editorState.history.doAction(action, () => props.sprite.moveAnimation(oldIdx, newIdx))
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
