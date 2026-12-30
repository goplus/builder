<script setup lang="ts">
import { useSignedIn } from '@/stores/user'
import AssetReviewWorkspace from '@/components/asset/library/demo/AssetReviewWorkspace.vue'

const signedIn = useSignedIn()
</script>

<template>
  <AssetReviewWorkspace v-if="signedIn.user?.capabilities.canManageAssets" :reviewer="signedIn.user.username" />
</template>
