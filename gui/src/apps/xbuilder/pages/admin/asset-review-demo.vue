<script setup lang="ts">
import CenteredWrapper from '@/components/common/CenteredWrapper.vue'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import AssetReviewWorkspace from '@/components/asset/library/demo/AssetReviewWorkspace.vue'
</script>

<template>
  <div class="h-full overflow-y-auto bg-grey-200">
    <NavbarWrapper centered class="border-b border-grey-400 bg-white">
      <template #left>
        <div class="flex items-center whitespace-nowrap px-3 text-sm font-medium text-primary-700">
          {{ $t({ zh: '素材审核', en: 'Asset review' }) }}
        </div>
      </template>
    </NavbarWrapper>
    <CenteredWrapper class="max-w-full px-4 py-6 tablet:px-5 tablet:py-8 desktop:px-0" size="large">
      <AssetReviewWorkspace :reviewer="$t({ zh: '演示管理员', en: 'Demo reviewer' })" />
    </CenteredWrapper>
  </div>
</template>
