<script lang="ts">
export type AccountMethodsMode = 'methods' | 'add' | 'remove'
</script>

<script setup lang="ts">
import { computed } from 'vue'

import { UIButton, UIConfirmDialog, UIFullWidthButton } from '@/components/ui'

import PrototypeMethods, { type ProviderName } from './PrototypeMethods.vue'
import PrototypeIdentity from './PrototypeIdentity.vue'
import { providerDetails, type DemoAccount } from './model'

const props = defineProps<{
  mode: AccountMethodsMode
  account: DemoAccount
  removeProvider: ProviderName
  providers: readonly ProviderName[]
}>()
const emit = defineEmits<{
  back: []
  signOut: []
  add: []
  select: [provider: ProviderName]
  remove: [provider: ProviderName]
  confirmRemove: []
}>()
const methodToRemove = computed(() => props.account.methods.find((method) => method.provider === props.removeProvider))
</script>

<template>
  <div class="account-methods-content flex min-h-0 flex-1 flex-col">
    <template v-if="mode === 'methods' || mode === 'remove'">
      <PrototypeIdentity
        class="mb-3 shrink-0"
        :name="account.name"
        :username="account.username"
        :initial="account.initial"
        :tone="account.tone"
      >
        <template #action>
          <UIButton
            v-radar="{ name: 'sign-out-button', label: '退出登录', desc: 'Sign out from the current account' }"
            type="white"
            size="small"
            class="shrink-0"
            @click="emit('signOut')"
            >退出登录</UIButton
          >
        </template>
      </PrototypeIdentity>
      <h2 class="m-0 shrink-0 text-xl font-semibold text-title">已有登录方式</h2>
      <div
        class="login-methods-list mt-3 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain border-t border-grey-300"
      >
        <div v-for="method in account.methods" :key="method.provider" class="shrink-0 border-b border-grey-300">
          <PrototypeIdentity
            :platform="providerDetails[method.provider].label"
            :name="method.identity"
            :initial="method.identity.charAt(0).toUpperCase()"
            :tone="providerDetails[method.provider].tone"
            :detail="'绑定于 ' + method.boundAt"
            status="可用"
          >
            <template #action>
              <UIButton
                v-radar="{
                  name: 'remove-login-method-button',
                  label: '移除' + providerDetails[method.provider].label,
                  desc: 'Verify the current account before removing this login method'
                }"
                type="white"
                size="small"
                class="shrink-0"
                :disabled="account.methods.length < 2"
                @click="emit('remove', method.provider)"
                >移除</UIButton
              >
            </template>
          </PrototypeIdentity>
        </div>
      </div>
      <p v-if="account.methods.length < 2" class="m-0 mt-2 shrink-0 text-xs text-hint-1">
        至少保留一种可用的登录方式。
      </p>
      <UIFullWidthButton
        v-radar="{
          name: 'add-login-method-button',
          label: '添加登录方式',
          desc: 'Choose another third-party login method'
        }"
        primary
        class="mt-4 shrink-0"
        @click="emit('add')"
      >
        <span aria-hidden="true" class="text-2xl leading-none">＋</span>添加登录方式
      </UIFullWidthButton>
    </template>
    <template v-else>
      <h2 class="m-0 shrink-0 text-2xl font-semibold text-title">添加登录方式</h2>
      <PrototypeIdentity
        class="my-4 shrink-0"
        heading="当前账号"
        :name="account.name"
        :username="account.username"
        :initial="account.initial"
        :tone="account.tone"
      />
      <PrototypeMethods :providers="providers" :allow-password="false" @select="emit('select', $event)" />
    </template>
    <UIConfirmDialog
      v-if="mode === 'remove' && methodToRemove != null"
      :visible="true"
      title="移除登录方式"
      :content="`移除后，无法使用${providerDetails[methodToRemove.provider].label}（${methodToRemove.identity}）登录账号。当前已登录的会话不会受到影响。`"
      cancel-text="取消"
      confirm-text="移除登录方式"
      @cancelled="emit('back')"
      @resolved="emit('confirmRemove')"
    >
      <PrototypeIdentity
        class="mt-2"
        :platform="providerDetails[methodToRemove.provider].label"
        :name="methodToRemove.identity"
        :initial="methodToRemove.identity.charAt(0).toUpperCase()"
        :tone="providerDetails[methodToRemove.provider].tone"
      />
    </UIConfirmDialog>
  </div>
</template>
