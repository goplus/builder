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
      @click="handleSelect(costume)"
    />
    <template v-if="state.gens.length > 0" #gens>
      <CostumeGenItem
        v-for="item in state.gens"
        :key="item.id"
        :gen="item.gen"
        :active="state.selectedGen === item"
        :is-default="false"
        :operable="{ removable: true }"
        show-image-preview
        @click="state.select(item.id)"
        @rename="handleRenameGen.fn(item.gen)"
        @remove="editorCtx.state.genState.spriteResources.remove(item)"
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
      <SpriteResourceGenDetail v-if="state.selectedGen != null" :key="state.selectedGen.id" :item="state.selectedGen" />
      <SpriteResourceDetailLayout
        v-else-if="state.selected != null"
        v-radar="{
          name: 'item-detail',
          desc: `Detail view of the selected item \u0022${state.selected.name}\u0022`,
          attrs: { name: state.selected.name }
        }"
        :media-size="
          selectedImage == null
            ? { width: 1, height: 1 }
            : { width: selectedImage.naturalWidth, height: selectedImage.naturalHeight }
        "
      >
        <template #header>
          <h4 class="flex w-full items-center justify-center gap-1">
            <AssetName>{{ state.selected.name }}</AssetName>
            <UIIcon
              v-radar="{ name: 'rename-button', desc: 'Click to rename the selected item' }"
              class="cursor-pointer text-grey-900 transition-colors hover:text-grey-800 active:text-grey-1000"
              :title="$t({ en: 'Rename', zh: '重命名' })"
              type="edit"
              @click="handleRename(state.selected)"
            />
          </h4>
        </template>
        <UIImg class="h-full w-full" :src="selectedImage?.src ?? null" :loading="selectedImageLoading" />
      </SpriteResourceDetailLayout>
    </template>
  </EditorList>
</template>

<script lang="ts">
export class CostumesEditorState {
  constructor(
    private getSprite: () => Sprite | null,
    private spriteResources: SpriteResourceGens
  ) {}

  get gens() {
    return this.spriteResources.gensFor(this.getSprite(), CostumeGen)
  }

  get selectedGen() {
    return this.gens.find((g) => g.id === this.selectedGenId.value) ?? null
  }

  private selectedGenId = ref<string | null>(null)

  /** The currently selected costume */
  get selected() {
    return this.selectedGen == null ? this.getSprite()?.defaultCostume ?? null : null
  }
  /** Select a costume or generation by its ID */
  select(id: string) {
    const item = this.gens.find((g) => g.id === id)
    if (item != null) {
      this.selectedGenId.value = item.id
      return
    }
    const sprite = this.getSprite()
    if (sprite != null && sprite.costumes.some((c) => c.id === id)) {
      // Preserve selectedGenId when router sync selects the finished costume sharing the same ID,
      // so undoing returns selection to the restored generation.
      if (this.selectedGenId.value !== id) this.selectedGenId.value = null
      sprite.setDefaultCostume(id)
    } else {
      this.selectedGenId.value = null
    }
  }
  /** Select a costume by its name */
  selectByName(name: string): void {
    const costume = this.getSprite()?.costumes.find((costume) => costume.name === name)
    if (costume == null) {
      capture(new Error(`Costume with name "${name}" not found`))
      return
    }
    if (this.selected?.id !== costume.id) this.select(costume.id)
  }
}
</script>

<script setup lang="ts">
import { ref } from 'vue'
import { capture, useMessageHandle } from '@/utils/exception'
import { useRenderableImage } from '@/utils/img-rendering'
import { useEnsureSignedIn } from '@/utils/user'
import { Costume } from '@/models/game/costume'
import { CostumeGen } from '@/models/game/gen/costume-gen'
import type { Sprite } from '@/models/game/sprite'
import { UIIcon, UIImg, UIMenu, UIMenuItem } from '@/components/ui'
import { useAddCostumeFromLocalFile, useRenameCostume, useRenameCostumeGen } from '@/components/asset'
import AssetName from '@/components/asset/AssetName.vue'
import CostumeGenItem from '@/components/asset/gen/costume/CostumeGenItem.vue'
import { useEditorCtx } from '../EditorContextProvider.vue'
import EditorList from '../common/EditorList.vue'
import type { SpriteResourceGens } from '../sprite-resource-gens'
import CostumeItem from './CostumeItem.vue'
import SpriteResourceDetailLayout from './SpriteResourceDetailLayout.vue'
import SpriteResourceGenDetail from './SpriteResourceGenDetail.vue'

const props = defineProps<{
  sprite: Sprite
  state: CostumesEditorState
}>()

const editorCtx = useEditorCtx()
const [selectedImage, selectedImageLoading] = useRenderableImage(() => props.state.selected?.img ?? null)
const ensureSignedIn = useEnsureSignedIn()
const handleAddGen = useMessageHandle(
  async () => {
    await ensureSignedIn()
    const item = editorCtx.state.genState.spriteResources.addCostume(props.sprite)
    props.state.select(item.id)
  },
  { en: 'Failed to add costume', zh: '添加造型失败' }
)
const handleRenameGen = useMessageHandle(useRenameCostumeGen(), {
  en: 'Failed to rename costume',
  zh: '重命名造型失败'
})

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
