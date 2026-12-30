<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from '@/utils/i18n'
import type { AssetType } from '@/apis/asset'
import { useSignedIn } from '@/stores/user'
import { UIButton, UILoading, UIModalDialog, UIModalClose, UIRadio, UIRadioGroup, useMessage } from '@/components/ui'
import CopyButton from '@/components/common/CopyButton.vue'
import AssetPreview from './AssetPreview.vue'
import { useDemoLibrary } from './library'
import { canUseLink, changeAudience, type Audience } from './model'

const props = defineProps<{ visible: boolean; id: string; visitor?: boolean }>()
const emit = defineEmits<{ cancelled: []; resolved: [type: AssetType] }>()
const { state, catalog, ready, store, submit } = useDemoLibrary()
const signedIn = useSignedIn()
const viewer = computed(() => signedIn.username ?? 'guest')
const loading = ref(true)
const record = computed(() => state.value[props.id])
const sample = computed(() =>
  catalog.value.find((s) => s.id === props.id && (!props.visitor || canUseLink(record.value.status)))
)
const link = new URL('/editor/~demo/assets', window.location.origin)
link.searchParams.set('asset', props.id)
const draft = ref<Audience | null>(null)
const audience = computed(() => draft.value ?? record.value.audience)
const message = useMessage()
const { t } = useI18n()

function saveAudience() {
  if (store(props.id, changeAudience(record.value, audience.value))) {
    draft.value = null
    message.success(t({ zh: '已更新分享范围', en: 'Sharing settings saved' }))
  }
}

const phase = ref<'files' | 'content' | null>(null)
let timer: number
function start() {
  const item = sample.value
  if (!item || phase.value || record.value.status !== 'private') return
  phase.value = 'files'
  const finish = () => {
    submit(item, audience.value)
    draft.value = null
    phase.value = null
  }
  timer = window.setTimeout(() => {
    if (item.result === 'incomplete') return finish()
    phase.value = 'content'
    timer = window.setTimeout(finish, 900)
  }, 600)
}
onMounted(async () => {
  await ready
  loading.value = false
})
onUnmounted(() => window.clearTimeout(timer))
</script>

<template>
  <UIModalDialog
    :visible="visible"
    :mask-closable="!phase"
    :close-on-esc="!phase"
    :radar="{ name: 'asset-share', desc: 'Share or reuse a library asset' }"
    size="small"
    @update:visible="emit('cancelled')"
  >
    <header class="flex h-14 items-center justify-between gap-3 border-b border-grey-400 px-6">
      <h2 class="truncate text-xl text-title">
        {{ visitor ? $t({ zh: '分享的素材', en: 'Shared asset' }) : $t({ zh: '分享素材', en: 'Share asset' }) }}
      </h2>
      <UIModalClose v-if="!phase" @click="emit('cancelled')" />
    </header>
    <UILoading v-if="loading" class="my-16" />
    <section v-else-if="sample" class="flex flex-col gap-4 p-6">
      <div class="flex items-center gap-3">
        <h3 class="truncate text-lg font-medium text-title">{{ $t(sample.name) }}</h3>
        <span v-if="visitor" class="ml-auto shrink-0 text-grey-800">{{ sample.owner }}</span>
      </div>
      <AssetPreview :sample="sample" />
      <footer v-if="visitor" class="flex justify-end">
        <UIButton
          v-if="record.savedBy?.includes(viewer)"
          v-radar="{ name: 'browse-personal', desc: 'View the saved reference' }"
          icon="check"
          @click="emit('resolved', sample.type)"
          >{{ $t({ zh: '查看我的素材库', en: 'View my library' }) }}</UIButton
        >
        <UIButton
          v-else
          v-radar="{ name: 'save-reference', desc: 'Save an asset reference' }"
          icon="plus"
          @click="store(id, { savedBy: [...(record.savedBy ?? []), viewer] })"
          >{{ $t({ zh: '加入我的素材库', en: 'Add to my library' }) }}</UIButton
        >
      </footer>
      <p v-else-if="record.status === 'invalid'">
        {{ $t({ zh: '缺少造型文件，补全后才能分享。', en: 'Add the missing costume before sharing.' }) }}
      </p>
      <p v-else-if="record.status === 'returned'" class="break-words">
        {{ $t({ zh: '这份素材暂时不能分享。', en: 'This asset cannot be shared yet.' }) }}
        <template v-if="record.history[0]?.decision === 'return'">{{ record.history[0].reason }}</template>
      </p>
      <template v-else>
        <UIRadioGroup
          v-radar="{
            name: 'share-audience',
            label: $t({ zh: '分享范围', en: 'Who can use this asset' }),
            desc: 'Choose who can use the asset'
          }"
          :value="audience"
          :disabled="phase != null"
          class="flex-wrap gap-x-6 gap-y-2"
          @update:value="draft = $event === 'everyone' ? 'everyone' : 'link'"
        >
          <UIRadio value="link" :label="$t({ zh: '仅获得链接的人', en: 'Anyone with the link' })" />
          <UIRadio value="everyone" :label="$t({ zh: '所有人', en: 'Everyone' })" />
        </UIRadioGroup>
        <p aria-live="polite" class="text-grey-800">
          <template v-if="phase === 'files'">{{ $t({ zh: '正在检查文件…', en: 'Checking files…' }) }}</template>
          <template v-else-if="phase === 'content'">
            {{ $t({ zh: '正在分类并检查内容…', en: 'Suggesting tags and checking content…' }) }}
          </template>
          <template v-else-if="audience === 'everyone'">
            {{
              $t({
                zh: '所有人都能使用，素材可能出现在公开素材库中。',
                en: 'Anyone can use this asset. It may appear in the public library.'
              })
            }}
          </template>
          <template v-else>
            {{
              $t({
                zh: '链接可以转发，素材不会出现在公开素材库中。',
                en: 'The link can be forwarded. This asset stays out of the public library.'
              })
            }}
          </template>
        </p>
        <UIButton
          v-if="record.status === 'private'"
          v-radar="{ name: 'share-button', desc: 'Create a link for the selected audience' }"
          icon="share"
          class="self-end"
          :loading="phase != null"
          @click="start"
          >{{ $t({ zh: '创建分享链接', en: 'Create share link' }) }}</UIButton
        >
        <footer v-else-if="audience !== record.audience" class="flex justify-end gap-3">
          <UIButton
            v-radar="{ name: 'cancel-audience', desc: 'Discard audience change' }"
            type="white"
            @click="draft = null"
          >
            {{ $t({ zh: '取消', en: 'Cancel' }) }}
          </UIButton>
          <UIButton v-radar="{ name: 'save-audience', desc: 'Save sharing settings' }" @click="saveAudience">
            {{ $t({ zh: '保存更改', en: 'Save changes' }) }}
          </UIButton>
        </footer>
        <p v-else-if="record.status === 'pending'">
          {{ $t({ zh: '安全检查通过后即可使用链接。', en: 'The link will be available after a safety check.' }) }}
        </p>
        <footer v-else class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            {{ $t({ zh: '链接仅限此浏览器', en: 'This browser only' }) }}
            <CopyButton :value="link.href" :label="{ zh: '复制链接', en: 'Copy link' }" />
          </div>
          <a
            v-radar="{ name: 'open-link', desc: 'Open the shared asset' }"
            class="link-primary"
            :href="link.href"
            target="_blank"
            rel="noopener"
            >{{ $t({ zh: '打开分享链接', en: 'Open share link' }) }}</a
          >
        </footer>
      </template>
    </section>
    <p v-else class="px-6 py-16 text-center">
      {{ $t({ zh: '这份素材暂时无法分享。', en: 'This asset is unavailable.' }) }}
    </p>
  </UIModalDialog>
</template>
