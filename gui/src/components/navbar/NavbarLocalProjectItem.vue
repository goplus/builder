<script setup lang="ts">
import { useRouter } from 'vue-router'
import { getLocalProjectEditorRoute } from '@/apps/xbuilder/router'
import { UIMenuItem } from '@/components/ui'
import openSvg from './icons/open.svg'

const router = useRouter()
</script>

<template>
  <UIMenuItem @click="router.push(getLocalProjectEditorRoute())">
    <template #icon><img :src="openSvg" /></template>
    {{ $t({ en: 'Open local directory...', zh: '打开本地目录...' }) }}
  </UIMenuItem>
</template>
