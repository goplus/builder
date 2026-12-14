<template>
  <section class="stage-panel h-full flex flex-col overflow-hidden">
    <UICardHeader class="h-11 w-20 max-w-full justify-center">
      {{ $t({ en: 'Stage', zh: '舞台' }) }}
    </UICardHeader>
    <main class="flex-[1_1_0] flex flex-col items-center">
      <div class="flex-none p-(--stage-inset)">
        <div
          v-radar="{ name: 'stage-overview', desc: 'Overview of the stage, click to view stage details' }"
          class="relative h-14 w-14 cursor-pointer flex items-center justify-center rounded-md border border-grey-400 transition-colors"
          :class="active ? 'p-0 border-2 border-primary-main bg-primary-200' : 'p-0.5 hover:bg-grey-300'"
          @click="activate"
        >
          <UIImg class="h-11 w-11 rounded-[4px] object-cover" :src="imgSrc" size="cover" :loading="imgLoading" />
        </div>
      </div>
      <UIDivider class="w-10" />
      <PanelScrollArea
        class="w-full flex-[1_0_72px]"
        :scrollport="fixedScrollbar ? entriesScrollport : null"
        :label="$t({ en: 'Scroll stage options', zh: '滚动舞台选项' })"
      >
        <div
          :id="entriesId"
          ref="entriesScrollport"
          class="scroll-container w-full flex-[1_0_72px] overflow-y-auto [scrollbar-width:thin]"
        >
          <div class="stage-entries flex flex-col items-start gap-2">
            <button
              v-radar="{
                name: 'backdrops-quick-entry',
                desc: 'Quick entry to open backdrops management tab in stage editor'
              }"
              :class="quickEntryClass"
              type="button"
              @click="openTab('backdrops')"
            >
              <!-- eslint-disable-next-line vue/no-v-html -->
              <span class="h-7.5 w-7.5 flex items-center justify-center" v-html="backdropSvg"></span>
              <span>{{ $t({ en: 'Backdrops', zh: '背景' }) }}</span>
            </button>
            <button
              v-radar="{
                name: 'sounds-quick-entry',
                desc: 'Quick entry to open sounds management tab in stage editor'
              }"
              :class="quickEntryClass"
              type="button"
              @click="openTab('sounds')"
            >
              <!-- eslint-disable-next-line vue/no-v-html -->
              <span class="h-7.5 w-7.5 flex items-center justify-center" v-html="soundSvg"></span>
              <span>{{ $t({ en: 'Sounds', zh: '声音' }) }}</span>
            </button>
            <button
              v-radar="{
                name: 'widgets-quick-entry',
                desc: 'Quick entry to open widgets management tab in stage editor'
              }"
              :class="quickEntryClass"
              type="button"
              @click="openTab('widgets')"
            >
              <!-- eslint-disable-next-line vue/no-v-html -->
              <span class="h-7.5 w-7.5 flex items-center justify-center" v-html="widgetSvg"></span>
              <span>{{ $t({ en: 'Widgets', zh: '控件' }) }}</span>
            </button>
          </div>
        </div>
      </PanelScrollArea>
    </main>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { UIImg, UIDivider, UICardHeader } from '@/components/ui'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { useEditorCtx } from '../../EditorContextProvider.vue'
import type { SelectedType } from '../../stage/StageEditor.vue'
import PanelScrollArea from '../common/PanelScrollArea.vue'
import widgetSvg from './widget.svg?raw'
import soundSvg from './sound.svg?raw'
import backdropSvg from './backdrop.svg?raw'

defineProps<{ fixedScrollbar: boolean }>()
const editorCtx = useEditorCtx()
const entriesScrollport = ref<HTMLElement | null>(null)
const entriesId = useId()

const active = computed(() => editorCtx.state.selected?.type === 'stage')

function activate() {
  editorCtx.state.select({ type: 'stage' })
}

function openTab(type: Extract<SelectedType, 'backdrops' | 'sounds' | 'widgets'>) {
  editorCtx.state.select({ type: 'stage' })
  editorCtx.state.stageState.select(type)
}

const backdrop = computed(() => editorCtx.project.stage.defaultBackdrop)
const [imgSrc, imgLoading] = useRenderableImageUrl(() => backdrop.value?.img)

const quickEntryClass =
  'h-14 w-14 cursor-pointer flex flex-col items-center justify-center gap-0.5 \
rounded-md border-none bg-grey-100 p-1 text-2xs text-grey-900 outline-none \
transition-colors hover:bg-grey-300'
</script>

<style scoped>
.stage-panel {
  --stage-inset: 12px;
}

.resizable-preview .stage-panel {
  --stage-inset: var(--ui-spacing-md);
  width: 72px;
}

.scroll-container {
  padding-block: var(--stage-inset);
  padding-inline-start: var(--stage-inset);
}
</style>
