<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useQuery } from '@/utils/query'
import { createReadinessScope, ReadinessProvider } from '@/utils/readiness'
import { getUIConfig } from '@/setup'
import type { CloudHelpers, ILocalCache } from '@/components/editor/common/editing'
import EditorContextProvider from '@/components/editor/game/EditorContextProvider.vue'
import GameEditorView from '@/components/editor/game/GameEditorView.vue'
import { EditMode, EditorState } from '@/components/editor/game/editor-state'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import { CodeEditorProvider, loadMonaco } from '@/components/editor/game/spx-code-editor'
import CopilotRoot from '@/components/copilot/CopilotRoot.vue'
import { createDefaultProject } from '@/components/project/game/default-project'
import { UIConfigProvider, UIDetailedLoading, UIError, UIMessageProvider, UIModalProvider } from '@/components/ui'
import type { CodeEditor } from '@/components/xgo-code-editor'

const params = new URLSearchParams(window.location.search)
const simpleMode = params.get('mode') !== 'normal'
const i18n = useI18n()
const config = computed(() => getUIConfig(i18n))
const readiness = createReadinessScope()

const noCloud: CloudHelpers = {
  async load() {
    throw new Error('No cloud project is configured for this preview')
  },
  async save() {
    throw new Error('This preview uses a local sample project')
  }
}
const noCache: ILocalCache = { load: async () => null, save: async () => {}, clear: async () => {} }

const preview = useQuery({
  async queryFn({ signal }) {
    const project = await createDefaultProject('local-preview', 'scheme-2', [])
    project.disposeOnSignal(signal)
    signal.throwIfAborted()
    const sprite = project.sprites[0]
    const firstLine = params.get('preset') === 'focus-batch' ? 'println unknownName' : 'println 100'
    sprite.setCode(`onStart => {\n\t${firstLine}\n\tglide 100, 200, 1\n\tprintln "done"\n}\n`)
    project.setMetadata({ displayName: '方案二验收' })
    const state = new EditorState(i18n, project, () => false, { username: null }, noCloud, noCache)
    state.disposeOnSignal(signal)
    state.selectEditMode(simpleMode ? EditMode.Simple : EditMode.Default)
    state.selectSprite(sprite.id)
    state.spriteState?.select('code')
    state.editing.startEditing()
    const monaco = await loadMonaco(i18n.lang.value)
    signal.throwIfAborted()
    return { project, sprite, state, monaco }
  },
  failureSummaryMessage: { en: 'Failed to load preview', zh: '加载验收项目失败' }
})

const data = preview.data

function handleEditorReady(codeEditor: CodeEditor) {
  Object.assign(window, { editingPreview: { ...data.value, codeEditor } })
}
</script>

<template>
  <UIConfigProvider :config="config">
    <UIMessageProvider>
      <UIModalProvider>
        <CopilotRoot :route-readiness="readiness">
          <ReadinessProvider :scope="readiness">
            <section class="h-screen w-full flex flex-col bg-grey-300">
              <header class="flex-none">
                <EditorNavbar
                  :project="data?.project ?? null"
                  :state="data?.state ?? null"
                  :title="data?.project.displayName"
                />
                <p v-if="simpleMode" class="px-4 py-2 text-sm">
                  删掉 <code>glide</code> 里的
                  <code>200</code>。先点代码框里的下一行，再点项目菜单、代码片段栏或右侧舞台，观察红线何时出现。
                </p>
              </header>
              <main class="flex-[1_1_0] min-h-0 flex gap-xl p-4 pt-2">
                <EditorContextProvider v-if="data != null" :project="data.project" :state="data.state">
                  <CodeEditorProvider :monaco="data.monaco" @ready="handleEditorReady">
                    <GameEditorView ruler-enabled />
                  </CodeEditorProvider>
                </EditorContextProvider>
                <UIError v-else-if="preview.error.value != null" :retry="preview.refetch">
                  {{ $t(preview.error.value.userMessage) }}
                </UIError>
                <UIDetailedLoading v-else :percentage="preview.progress.value.percentage">
                  加载验收项目中…
                </UIDetailedLoading>
              </main>
            </section>
          </ReadinessProvider>
        </CopilotRoot>
      </UIModalProvider>
    </UIMessageProvider>
  </UIConfigProvider>
</template>
