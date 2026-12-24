<template>
  <EditorList
    v-radar="{ name: 'costumes-management', desc: 'Managing costumes of current sprite' }"
    resource-type="costume"
    :sortable="{ list: sprite.costumes }"
    @sorted="handleSorted"
  >
    <CostumeItem
      v-for="costume in sprite.costumes"
      :key="costume.id"
      :costume="costume"
      operable
      :selectable="{ selected: state.selected?.id === costume.id }"
      :loading="editorCtx.state.genState.isEditBusy(costume)"
      @click="handleSelect(costume)"
    />
    <template v-if="sprite.costumeGens.length > 0" #gens>
      <CostumeGenItem
        v-for="gen in sprite.costumeGens"
        :key="gen.id"
        :gen="gen"
        :active="state.selectedGen?.id === gen.id"
        :is-default="false"
        :operable="{ removable: true }"
        @click="state.select(gen.id)"
        @rename="handleRenameGen.fn(gen)"
        @remove="handleRemoveGen(gen)"
      />
    </template>
    <template #add-options>
      <UIMenu>
        <UIMenuItem
          v-radar="{ name: 'add-from-local-file', desc: 'Click to add costume from local file' }"
          @click="handleAddFromLocalFile"
          >{{ $t({ en: 'Select local file', zh: '选择本地文件' }) }}</UIMenuItem
        >
        <UIMenuItem
          v-radar="{ name: 'generate-costume', desc: 'Generate a costume with AI' }"
          @click="handleAddGen.fn"
          >{{ $t({ en: 'Generate with AI', zh: '使用 AI 生成' }) }}</UIMenuItem
        >
      </UIMenu>
    </template>
    <template #detail>
      <SpriteContentGenDetail v-if="state.selectedGen != null" :key="state.selectedGen.id" :gen="state.selectedGen" />
      <ImageEditWorkspace
        v-else-if="state.selected != null"
        :key="state.selected.id"
        :target="state.selected"
        @rename="handleRename(state.selected)"
      />
    </template>
  </EditorList>
</template>

<script lang="ts">
export class CostumesEditorState {
  constructor(private getSprite: () => Sprite | null) {}

  private selectedIdRef = ref<string | null>(null)

  private get gens() {
    return this.getSprite()?.costumeGens ?? []
  }

  get selectedGen() {
    const id = this.selectedIdRef.value
    if (id == null) return null
    return this.gens.find((g) => g.id === id) ?? null
  }

  /** The currently selected costume */
  get selected() {
    return this.selectedGen == null ? this.getSprite()?.defaultCostume ?? null : null
  }
  /** Select a costume or generation by its ID */
  select(id: string) {
    const sprite = this.getSprite()
    if (sprite == null) {
      this.selectedIdRef.value = null
      return
    }
    if (sprite.costumeGens.some((g) => g.id === id)) {
      this.selectedIdRef.value = id
      return
    }
    if (sprite.costumes.some((c) => c.id === id)) {
      // Preserve selectedIdRef when selecting a finished costume that shares the same ID as its generation,
      // so undoing the adoption automatically restores selection to the generation.
      if (this.selectedIdRef.value !== id) this.selectedIdRef.value = null
      sprite.setDefaultCostume(id)
    } else {
      this.selectedIdRef.value = null
    }
  }
  /** Select a costume or generation by its name */
  selectByName(name: string): void {
    const sprite = this.getSprite()
    const costume = sprite?.costumes.find((c) => c.name === name)
    if (costume != null) {
      if (this.selected?.id !== costume.id) this.select(costume.id)
      return
    }
    const gen = this.gens.find((g) => g.name === name)
    if (gen != null) {
      if (this.selectedGen?.id !== gen.id) this.select(gen.id)
      return
    }
    capture(new Error(`Costume with name "${name}" not found`))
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
import { ref } from 'vue'
import { capture, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { shiftPath, type PathSegments } from '@/utils/route'
import { useEnsureSignedIn } from '@/utils/user'
import { ensureValidCostumeName } from '@/models/game/common/asset-name'
import { resourceCostumeName } from '@/models/game/common/resource'
import { Costume } from '@/models/game/costume'
import { getSpriteSettings } from '@/models/game/gen/common'
import { CostumeGen } from '@/models/game/gen/costume-gen'
import type { Sprite } from '@/models/game/sprite'
import { UIMenu, UIMenuItem } from '@/components/ui'
import { useAddCostumeFromLocalFile, useRenameCostume, useRenameCostumeGen } from '@/components/asset'
import CostumeGenItem from '@/components/asset/gen/costume/CostumeGenItem.vue'
import { useEditorCtx } from '../EditorContextProvider.vue'
import EditorList from '../common/EditorList.vue'
import ImageEditWorkspace from '../common/image-edit/ImageEditWorkspace.vue'
import CostumeItem from './CostumeItem.vue'
import SpriteContentGenDetail from './SpriteContentGenDetail.vue'

const props = defineProps<{
  sprite: Sprite
  state: CostumesEditorState
}>()

const editorCtx = useEditorCtx()
const i18n = useI18n()
const ensureSignedIn = useEnsureSignedIn()
const handleAddGen = useMessageHandle(
  async () => {
    await ensureSignedIn()
    const { artStyle, perspective } = getSpriteSettings(props.sprite)
    const name = ensureValidCostumeName(i18n.t(resourceCostumeName) + '1', props.sprite)
    const gen = new CostumeGen({
      settings: { artStyle, perspective, name },
      referenceCostumeId: props.sprite.defaultCostume?.id
    })
    const action = { name: { en: 'Add costume', zh: '添加造型' } }
    await editorCtx.state.history.doAction(action, () => props.sprite.addCostumeGen(gen))
    props.state.select(gen.id)
  },
  { en: 'Failed to add costume', zh: '添加造型失败' }
)
const handleRenameGen = useMessageHandle(useRenameCostumeGen(), {
  en: 'Failed to rename costume',
  zh: '重命名造型失败'
})
const handleRemoveGen = useMessageHandle(
  async (gen: CostumeGen) => {
    const action = { name: { en: 'Remove costume', zh: '删除造型' } }
    await editorCtx.state.history.doAction(action, () => {
      void editorCtx.state.genState.cancel(gen)
      props.sprite.removeCostumeGen(gen.id)
    })
  },
  { en: 'Failed to remove costume', zh: '删除造型失败' }
).fn

function handleSelect(costume: Costume) {
  if (props.sprite.defaultCostume?.id === costume.id) {
    props.state.select(costume.id)
    return
  }
  const action = { name: { en: 'Set default costume', zh: '设置默认造型' } }
  editorCtx.state.history.doAction(action, () => props.state.select(costume.id))
}

const addFromLocalFile = useAddCostumeFromLocalFile()
const handleAddFromLocalFile = useMessageHandle(() => addFromLocalFile(props.sprite), {
  en: 'Failed to add from local file',
  zh: '从本地文件添加失败'
}).fn

const handleSorted = useMessageHandle(
  async (oldIdx: number, newIdx: number) => {
    const action = { name: { en: 'Update costume order', zh: '更新造型顺序' } }
    await editorCtx.state.history.doAction(action, () => props.sprite.moveCostume(oldIdx, newIdx))
  },
  {
    en: 'Failed to update costume order',
    zh: '更新造型顺序失败'
  }
).fn

const renameCostume = useRenameCostume()
const handleRename = useMessageHandle(renameCostume, {
  en: 'Failed to rename costume',
  zh: '重命名造型失败'
}).fn
</script>
