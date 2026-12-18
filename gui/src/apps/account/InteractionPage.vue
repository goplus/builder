<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { UIButton, UIError, UILoading } from '@/components/ui'
import InteractionSteps from './InteractionSteps.vue'
import { invalidEntry, outcomeMessage, progressMessage, unavailable } from './messages'
import { useInteraction } from './use-interaction'

const route = useRoute()
const { interaction, draft, error, busy, navigating, notice, retryAfter, homeRevision, start, submit, reload } =
  useInteraction()
const message = computed(
  () => notice.value ?? (interaction.value?.status === 'active' ? progressMessage(interaction.value) : null)
)
</script>

<template>
  <div class="flex flex-col gap-4" :aria-busy="busy">
    <template v-if="error != null">
      <UIError :retry="error === invalidEntry || error === unavailable ? undefined : reload">
        {{ $t(error) }}
      </UIError>
      <UIButton v-if="route.path === '/' && route.fullPath !== '/'" size="large" @click="$router.replace('/')">
        {{ $t({ en: 'Back to account', zh: '返回账号页面' }) }}
      </UIButton>
    </template>
    <div v-else-if="navigating" class="flex flex-col items-center gap-4" role="status">
      <UILoading />
      {{ $t({ en: 'Redirecting...', zh: '正在跳转...' }) }}
    </div>
    <InteractionSteps
      v-else-if="interaction?.status === 'active'"
      :state="interaction"
      :draft="draft"
      :busy="busy"
      :retry-after="retryAfter"
      @submit="submit"
      @reload="reload"
    >
      <p v-if="message != null" class="rounded-md bg-grey-300 p-3 text-grey-1000" role="alert">{{ $t(message) }}</p>
    </InteractionSteps>
    <template v-else-if="interaction != null">
      <h1 class="text-xl font-semibold text-title" role="status">{{ $t(outcomeMessage(interaction)) }}</h1>
      <p v-if="notice != null" role="alert">{{ $t(notice) }}</p>
      <UIButton
        v-if="interaction.actions[0] === 'returnToApp'"
        size="large"
        :disabled="busy"
        @click="submit({ action: 'returnToApp' })"
      >
        {{ $t({ en: 'Return to app', zh: '返回应用' }) }}
      </UIButton>
      <UIButton v-if="interaction.type === 'signIn'" size="large" :disabled="busy" @click="start({ type: 'signIn' })">
        {{ $t({ en: 'Sign in again', zh: '重新登录' }) }}
      </UIButton>
    </template>
    <template v-else-if="route.path === '/' && route.hash === ''">
      <p v-if="notice != null" class="rounded-md bg-primary-100 p-3 text-grey-1000" role="status">{{ $t(notice) }}</p>
      <slot :start="start" :busy="busy" :revision="homeRevision" />
    </template>
    <UILoading v-else class="self-center" />
  </div>
</template>
