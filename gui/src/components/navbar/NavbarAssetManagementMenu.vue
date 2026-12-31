<script setup lang="ts">
import { useMessageHandle } from '@/utils/exception'
import { AssetType } from '@/apis/asset'
import { useAssetLibraryManagement } from '@/components/asset'
import { UIMenuGroup, UIMenuItem } from '@/components/ui'

const props = defineProps<{ local?: boolean }>()
const manageAssets = useMessageHandle(useAssetLibraryManagement(props.local)).fn
</script>

<template>
  <UIMenuGroup>
    <UIMenuItem @click="manageAssets(AssetType.Sprite)">
      {{ $t({ en: 'Manage sprites', zh: '管理精灵' }) }}
    </UIMenuItem>
    <UIMenuItem @click="manageAssets(AssetType.Sound)">
      {{ $t({ en: 'Manage sounds', zh: '管理声音' }) }}
    </UIMenuItem>
    <UIMenuItem @click="manageAssets(AssetType.Backdrop)">
      {{ $t({ en: 'Manage backdrops', zh: '管理背景' }) }}
    </UIMenuItem>
  </UIMenuGroup>
</template>
