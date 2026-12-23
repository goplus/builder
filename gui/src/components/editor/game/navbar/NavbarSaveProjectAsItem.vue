<template>
  <UIMenuItem :disabled="context == null || !isOnline" @click="handleSaveAs">
    <template #icon><img :src="saveAsProjectSvg" alt="" /></template>
    {{ $t({ en: 'Save as my project...', zh: '另存为我的项目...' }) }}
  </UIMenuItem>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import { getOwnProjectEditorRoute } from '@/apps/xbuilder/router'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import { useEnsureSignedIn } from '@/utils/user'
import { useSaveProjectAs } from '@/components/project/game'
import { UIMenuItem } from '@/components/ui'
import { EditingMode } from '../../common/editing'
import type { GameEditorContext } from '../editor-state'
import saveAsProjectSvg from './icons/save-as-project.svg'

const props = defineProps<{ context: GameEditorContext | null }>()
const router = useRouter()
const { t } = useI18n()
const { isOnline } = useNetwork()
const ensureSignedIn = useEnsureSignedIn()
const saveProjectAs = useSaveProjectAs()

const handleSaveAs = useMessageHandle(
  async () => {
    const context = props.context
    if (context == null) return
    await ensureSignedIn()
    const snapshot = await context.project.export(context.project.getSignal())
    const name = await saveProjectAs(
      snapshot,
      t({
        en: 'Your copy will open in the editor after you save it.',
        zh: '保存后，编辑器会打开你的项目副本。'
      })
    )
    // The copy preserves these edits, so opening it should skip the discard confirmation.
    if (context.editing.mode === EditingMode.EffectFree) context.editing.resetDirty()
    await router.push(getOwnProjectEditorRoute(name))
  },
  { en: 'Failed to save project', zh: '保存项目失败' }
).fn
</script>
