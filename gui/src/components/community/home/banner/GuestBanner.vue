<script setup lang="ts">
import { openHomeSignInPreview } from '@/components/community/home/sign-in-preview'
import { useSignedIn } from '@/stores/user'
import { UIButton, UICard } from '@/components/ui'
import bgImg from './bg.png'

const signedIn = useSignedIn()

function handleJoin() {
  if (import.meta.env.PLATFORM_PREVIEW) return openHomeSignInPreview()
  signedIn.signIn()
}
</script>

<template>
  <UICard class="p-3">
    <div
      class="relative rounded-md bg-[#f0faff] bg-no-repeat px-13 pt-12 pb-12.5 text-[#073156]"
      :style="{
        backgroundImage: `url(${bgImg})`,
        backgroundSize: '270px 190px',
        backgroundPosition: 'center right 54px'
      }"
    >
      <h1 class="text-[24px]/[1.5]">
        {{ $t({ en: 'Join XBuilder', zh: '加入 XBuilder' }) }}
      </h1>
      <h4 class="mt-2 text-sm">
        {{ $t({ en: 'Build and share your projects', zh: '创作并分享你的作品' }) }}
      </h4>
      <UIButton
        v-radar="{ name: 'join-now-button', desc: 'Click to sign in/up' }"
        class="mt-7"
        type="primary"
        size="large"
        @click="handleJoin"
      >
        {{ $t({ en: 'Join now', zh: '立即加入' }) }}
      </UIButton>
    </div>
  </UICard>
</template>
