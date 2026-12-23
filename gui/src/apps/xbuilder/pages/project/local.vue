<script setup lang="ts">
import { shallowRef, ref, type Component } from 'vue'
import { useI18n } from '@/utils/i18n'
import { getProjectEditorPageComponent } from '@/components/editor/common/editor-page'
import { DirectorySession } from '@/components/editor/local/session'
import { LocalDirectory } from '@/models/common/localdir'
import DirectoryEditor from '@/components/editor/local/DirectoryEditor.vue'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import { UIButton } from '@/components/ui'

defineProps<{ inEditorPath: string | string[] }>()
const picker = (
  window as Window & { showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle> }
).showDirectoryPicker
const current = shallowRef<{ directory: DirectorySession; page: Component } | null>(null)
const loading = ref(false)
const error = ref('')
const { t } = useI18n()

async function open() {
  if (!picker) return
  loading.value = true
  error.value = ''
  try {
    const root = await picker.call(window, { mode: 'readwrite' })
    const storage = new LocalDirectory(root)
    let metadata
    try {
      metadata = await storage.readMetadata()
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
      throw new Error(
        t({ en: 'Select a folder containing builder-meta.json.', zh: '请选择包含 builder-meta.json 的项目目录。' })
      )
    }
    const page = await getProjectEditorPageComponent(metadata.type)
    current.value = { page, directory: new DirectorySession(root.name, storage) }
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'AbortError')) error.value = String(e)
  } finally {
    loading.value = false
  }
}
</script>
<template>
  <DirectoryEditor v-if="current" v-bind="current" :in-editor-path="inEditorPath" />
  <div v-else class="h-full flex flex-col">
    <NavbarWrapper />
    <main class="flex flex-1 items-center justify-center flex-col gap-4">
      <template v-if="picker">
        <p>
          {{
            t({
              en: 'Edits are saved directly to the selected project directory.',
              zh: '编辑结果将自动保存到所选项目目录。'
            })
          }}
        </p>
        <UIButton type="primary" :loading="loading" @click="open">{{
          t({ en: 'Open local directory...', zh: '打开本地目录...' })
        }}</UIButton>
      </template>
      <p v-else>
        {{
          t({
            en: 'Open this page over HTTPS or localhost in desktop Chrome or Edge.',
            zh: '请在桌面版 Chrome 或 Edge 中通过 HTTPS 或 localhost 打开。'
          })
        }}
      </p>
      <p v-if="error" role="alert">{{ error }}</p>
    </main>
  </div>
</template>
