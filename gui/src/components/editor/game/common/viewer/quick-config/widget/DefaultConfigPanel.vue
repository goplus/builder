<script lang="ts" setup>
import type { GameProject } from '@/models/game/project'
import { UITooltip } from '@/components/ui'
import { useEditorState } from '@/components/editor/common/EditorStateProvider.vue'
import ConfigPanel from '../common/ConfigPanel.vue'
import ConfigItem from '../common/ConfigItem.vue'
import ZorderConfigDropdown, { moveActionNames, type MoveAction } from '../common/ZorderConfigDropdown.vue'
import type { WidgetLocalConfig } from '../utils'
import { useQuickConfigContext } from '../QuickConfigWrapper.vue'

const props = defineProps<{
  localConfig: WidgetLocalConfig
  project: GameProject
}>()

const editorState = useEditorState()
const { updateConfigType } = useQuickConfigContext()

function handleOpenSubPanel(configType: 'pos' | 'size') {
  updateConfigType(configType, true)
}

async function moveZorder(direction: MoveAction) {
  await editorState.history.doAction({ name: moveActionNames[direction] }, () => {
    const { localConfig, project } = props
    if (direction === 'up') {
      project.stage.upWidgetZorder(localConfig.id)
    } else if (direction === 'down') {
      project.stage.downWidgetZorder(localConfig.id)
    } else if (direction === 'top') {
      project.stage.topWidgetZorder(localConfig.id)
    } else if (direction === 'bottom') {
      project.stage.bottomWidgetZorder(localConfig.id)
    }
  })
}
</script>

<template>
  <ConfigPanel
    v-radar="{ name: 'widget-quick-config-panel', desc: 'Quick config for widget position, size and layer order' }"
  >
    <div class="flex items-center gap-1">
      <UITooltip>
        {{ $t({ en: 'Position', zh: '位置' }) }}
        <template #trigger>
          <ConfigItem icon="position" @click="handleOpenSubPanel('pos')" />
        </template>
      </UITooltip>
      <UITooltip>
        {{ $t({ en: 'Size', zh: '大小' }) }}
        <template #trigger>
          <ConfigItem icon="resize" @click="handleOpenSubPanel('size')" />
        </template>
      </UITooltip>
      <ZorderConfigDropdown type="widget" @move-zorder="moveZorder">
        <UITooltip>
          {{ $t({ en: 'Layer order', zh: '图层顺序' }) }}
          <template #trigger>
            <ConfigItem icon="layer" />
          </template>
        </UITooltip>
      </ZorderConfigDropdown>
    </div>
  </ConfigPanel>
</template>
