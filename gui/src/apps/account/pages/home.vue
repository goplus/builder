<script setup lang="ts">
import { usePageTitle } from '@/utils/utils'
import InteractionPage from '../InteractionPage.vue'
import SignInMethods from '../SignInMethods.vue'

usePageTitle({ en: 'XBuilder Account', zh: 'XBuilder 账号' })
</script>

<template>
  <InteractionPage v-slot="{ start, busy, revision }">
    <SignInMethods :key="revision" :busy="busy" @start="start" />
  </InteractionPage>
</template>
