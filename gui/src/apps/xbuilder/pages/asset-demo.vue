<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { usePageTitle } from '@/utils/utils'
import { useI18n } from '@/utils/i18n'
import { AssetType } from '@/apis/asset'
import { humanizeAssetType, type AssetModel } from '@/models/game/common/asset'
import { Backdrop } from '@/models/game/backdrop'
import { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import {
  UIButton,
  UIIcon,
  UISelect,
  UISelectOption,
  UISearchableDialog,
  useConfirmDialogWithResult
} from '@/components/ui'
import logo from '@/components/navbar/logo.svg'
import AssetLibraryModal from '@/components/asset/library/AssetLibraryModal.vue'
import BackdropPreview from '@/components/asset/library/BackdropPreview.vue'
import SoundPreview from '@/components/asset/library/SoundPreview.vue'
import SpritePreview from '@/components/asset/library/SpritePreview.vue'
import { useDemoLibrary } from '@/components/asset/library/demo/library'
import DemoControls from '@/components/asset/library/demo/DemoControls.vue'
import SubmissionDetail from '@/components/asset/library/demo/SubmissionDetail.vue'
import {
  type Check,
  type Role,
  type Sample,
  isPublic,
  recommendations,
  samples,
  search,
  share,
  statusLabels,
  toAsset
} from '@/components/asset/library/demo/model'
import beach from '@/components/asset/library/demo/images/beach.png'

const { t } = useI18n()
const confirm = useConfirmDialogWithResult()
usePageTitle({ zh: '素材库演示', en: 'Library demo' })
const { state, store, resetLibrary } = useDemoLibrary()

const project = shallowRef(new GameProject())
const visible = ref(true)
const linkId = new URLSearchParams(window.location.search).get('shared') ?? ''
const role = ref<Role>(linkId === '' ? 'creator' : 'visitor')
const selectedId = ref(linkId || samples[0].id)
const viewingLink = ref(linkId !== '')
const assetType = ref(AssetType.Sprite)
const source = ref<'public' | 'personal'>('public')
const checking = ref<Check | null>(null)
let timer: number
onUnmounted(() => {
  window.clearTimeout(timer)
  project.value.dispose()
})

const items = computed(() => {
  if (role.value === 'creator') return samples.filter((s) => s.owner === '小禾')
  return samples.filter((s) => s.id === selectedId.value && isPublic(state.value[s.id].status))
})
const selected = computed(() => items.value.find((s) => s.id === selectedId.value) ?? items.value[0])
const title = computed(() => {
  if (role.value === 'creator') return t({ zh: '我的素材库', en: 'My library' })
  return t({ zh: '分享的素材', en: 'Shared asset' })
})

function switchRole(next: Role) {
  if (next === role.value) return
  role.value = next
  viewingLink.value = false
  source.value = 'public'
}
function openLink(id: string) {
  switchRole('visitor')
  selectedId.value = id
  viewingLink.value = true
}
function browse(library: 'public' | 'personal') {
  assetType.value = selected.value?.type ?? AssetType.Sprite
  source.value = library
  viewingLink.value = false
}
function submit(sample: Sample) {
  if (checking.value != null) return
  checking.value = { id: sample.id, phase: 'files' }
  const result = share(sample)
  function finish() {
    if (state.value[sample.id].status === 'private') store(sample.id, { status: result })
    checking.value = null
  }
  timer = window.setTimeout(() => {
    if (result === 'invalid') return finish()
    checking.value = { id: sample.id, phase: 'content' }
    timer = window.setTimeout(finish, 1000)
  }, 650)
}
function list(library: 'public' | 'personal', keyword: string) {
  return search(state.value, library, keyword, assetType.value).map((s) => toAsset(s, t(s.name)))
}
function add({ models }: { models: AssetModel[] }) {
  for (const model of models) {
    if (model instanceof Sprite) project.value.addSprite(model)
    else if (model instanceof Backdrop) {
      project.value.stage.addBackdrop(model)
      project.value.stage.setDefaultBackdrop(model.id)
    } else project.value.addSound(model)
  }
  visible.value = false
}
async function reset() {
  if (
    !(await confirm({
      title: t({ zh: '重置演示？', en: 'Reset the demo?' }),
      content: t({
        zh: '将清除这个浏览器里的演示记录和项目中添加的素材。',
        en: 'This clears the demo library changes in this browser and removes assets from the demo project.'
      }),
      confirmText: t({ zh: '重置', en: 'Reset' })
    }))
  )
    return
  window.clearTimeout(timer)
  checking.value = null
  assetType.value = AssetType.Sprite
  resetLibrary()
  project.value.dispose()
  project.value = new GameProject()
  switchRole('creator')
  selectedId.value = samples[0].id
  if (linkId !== '') window.history.replaceState(window.history.state, '', '/asset-demo')
}
</script>

<template>
  <main class="flex h-full flex-col">
    <header class="flex h-16 flex-none items-center gap-5 bg-white px-6">
      <img :src="logo" alt="XBuilder" />
      <h1 class="text-lg text-title">{{ $t({ zh: '沙滩寻宝 · 演示项目', en: 'Beach treasure · Demo project' }) }}</h1>
      <span v-if="project.stage.defaultBackdrop" class="text-grey-800"
        >{{ $t({ zh: '背景', en: 'Backdrop' }) }} · {{ project.stage.defaultBackdrop.name }}</span
      >
      <UIButton
        v-radar="{ name: 'open-library', desc: 'Reopen the asset demo' }"
        class="ml-auto"
        @click="visible = true"
      >
        {{ $t({ zh: '打开素材库', en: 'Open library' }) }}
      </UIButton>
    </header>
    <div
      class="relative flex flex-1 items-end justify-center gap-4 overflow-auto bg-cover bg-center pb-[8vh] [image-rendering:pixelated]"
      :style="{ backgroundImage: `url(${beach})` }"
    >
      <BackdropPreview
        v-if="project.stage.defaultBackdrop"
        class="absolute! inset-0"
        :backdrop="project.stage.defaultBackdrop"
      />
      <div v-if="project.sounds.length" class="absolute left-6 top-6 flex gap-2">
        <div
          v-for="sound in project.sounds"
          :key="sound.id"
          class="flex items-center gap-3 rounded-lg bg-white px-4 py-2"
        >
          <SoundPreview :sound="sound" />{{ sound.name }}
        </div>
      </div>
      <SpritePreview v-for="sprite in project.sprites" :key="sprite.id" :sprite="sprite" class="h-40 w-52" />
    </div>

    <AssetLibraryModal
      v-if="visible && role === 'visitor' && !viewingLink"
      :key="assetType"
      v-model:source="source"
      visible
      :demo="{ list, recommendations: recommendations[assetType] }"
      :type="assetType"
      :project="project"
      @cancelled="visible = false"
      @resolved="add"
    >
      <template #demo-controls>
        <UISelect
          v-model:value="assetType"
          v-radar="{ name: 'library-type', desc: 'Choose asset type' }"
          class="ml-5 w-36"
        >
          <UISelectOption v-for="kind in AssetType" :key="kind" :value="kind">{{
            $t(humanizeAssetType(kind))
          }}</UISelectOption>
        </UISelect>
        <DemoControls :role="role" @switch="switchRole" @reset="reset" />
      </template>
    </AssetLibraryModal>

    <UISearchableDialog
      v-else-if="visible"
      :radar="{ name: 'asset-demo-management', desc: 'Manage demo submissions' }"
      visible
      style="width: 1076px"
      :title="title"
      @update:visible="visible = false"
    >
      <template #input>
        <DemoControls :role="role" @switch="switchRole" @reset="reset" />
      </template>
      <div class="flex min-h-120">
        <aside v-if="role !== 'visitor'" class="w-56 flex-none border-r border-grey-400 px-3 py-4">
          <h3 class="px-3 pb-3 text-sm text-grey-700">{{ $t({ zh: '我的素材', en: 'My assets' }) }}</h3>
          <button
            v-for="item in items"
            :key="item.id"
            v-radar="{ name: 'submission', attrs: { name: $t(item.name) }, desc: 'Inspect this asset' }"
            type="button"
            :aria-pressed="selected === item"
            class="flex w-full cursor-pointer items-center gap-3 rounded-md border-0 px-3 py-2 text-left"
            :class="selected === item ? 'bg-primary-100 text-primary-700' : 'bg-white text-title hover:bg-grey-200'"
            @click="selectedId = item.id"
          >
            <span class="flex size-13 shrink-0 items-center justify-center">
              <UIIcon v-if="item.type === AssetType.Sound" type="sound" class="size-7 text-primary-600" />
              <img v-else :src="item.frames[0]" class="w-full [image-rendering:pixelated]" alt="" />
            </span>
            <span class="flex flex-col gap-1">
              {{ $t(item.name) }}
              <span class="text-sm text-grey-700">{{
                checking?.id === item.id
                  ? $t({ zh: '检查中', en: 'Checking' })
                  : $t(statusLabels[state[item.id].status])
              }}</span>
            </span>
          </button>
        </aside>
        <SubmissionDetail
          v-if="selected != null"
          :key="`${role}-${selected.id}`"
          :role="role"
          :sample="selected"
          :submission="state[selected.id]"
          :checking="checking"
          @submit="submit(selected)"
          @update="store(selected.id, $event)"
          @open="openLink(selected.id)"
          @browse="browse"
        />
        <div v-else class="m-auto flex flex-col items-center gap-5">
          {{ $t({ zh: '这个分享链接暂时不可用。', en: 'This shared asset is unavailable.' }) }}
          <UIButton
            v-radar="{ name: 'browse-library', desc: 'Open the public library' }"
            @click="viewingLink = false"
            >{{ $t({ zh: '查看公开素材库', en: 'Browse public library' }) }}</UIButton
          >
        </div>
      </div>
    </UISearchableDialog>
  </main>
</template>
