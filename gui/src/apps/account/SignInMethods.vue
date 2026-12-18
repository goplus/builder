<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'
import { getCleanupSignal } from '@/utils/disposable'
import { useMessageHandle } from '@/utils/exception'
import { composeQuery, QueryMode, useQuery } from '@/utils/query'
import { getSession, listSignInMethods, revokeSession } from '@/apis/account'
import type { CreateInteraction } from '@/apis/account/interactions'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { UIButton, UIError, UILoading, UIPagination } from '@/components/ui'
import AccountSummary from './AccountSummary.vue'
import IdentityDetails from './IdentityDetails.vue'

defineProps<{ busy: boolean }>()
defineEmits<{ start: [input: CreateInteraction] }>()

const router = useRouter()
const signal = getCleanupSignal(onBeforeUnmount)
const signedIn = router.options.history.state?.signedIn === true
const pageSize = 5
const page = ref(1)

function signIn() {
  return router.replace('/sign-in')
}

const sessionQuery = useQuery({
  mode: QueryMode.BlockingRefresh,
  queryFn: ({ signal }) => getSession(signal),
  failureSummaryMessage: { en: 'Failed to load your account', zh: '加载账号失败' }
})
const session = sessionQuery.data

const methodsQuery = useQuery({
  mode: QueryMode.BlockingRefresh,
  queryFn: async (ctx) => {
    const currentSession = await composeQuery(ctx, sessionQuery)
    if (currentSession == null) {
      // Don't loop back to sign-in if the browser did not keep the new session.
      if (!signedIn && !ctx.signal.aborted) await signIn()
      return null
    }
    try {
      const response = await listSignInMethods({ pageIndex: page.value, pageSize }, ctx.signal)
      ctx.signal.throwIfAborted()
      // A removal in another tab can make the requested page disappear.
      if (page.value > 1 && response.data.length === 0 && response.total > 0) {
        page.value = 1
        return await listSignInMethods({ pageIndex: 1, pageSize }, ctx.signal)
      }
      return response
    } catch (e) {
      if (ctx.signal.aborted || !(e instanceof ApiException) || e.code !== ApiExceptionCode.errorUnauthorized) throw e
      await signIn()
      return null
    }
  },
  failureSummaryMessage: { en: 'Failed to load sign-in methods', zh: '加载登录方式失败' }
})
const methods = computed(() => methodsQuery.data.value?.data ?? [])
const pageCount = computed(() => Math.ceil((methodsQuery.data.value?.total ?? 0) / pageSize))

function changePage(pageIndex: number) {
  page.value = pageIndex
  methodsQuery.refetch()
}

const { fn: signOut, isLoading: signingOut } = useMessageHandle(
  async () => {
    try {
      await revokeSession()
    } catch (e) {
      if (!(e instanceof ApiException && e.code === ApiExceptionCode.errorUnauthorized)) throw e
    }
    if (!signal.aborted) void signIn()
  },
  { en: 'Could not sign out. Check your sign-in status.', zh: '无法退出登录，请检查登录状态。' }
)
</script>

<template>
  <UILoading v-if="sessionQuery.isLoading.value || signingOut" class="self-center" />
  <UIError v-else-if="sessionQuery.error.value != null" :retry="sessionQuery.refetch">
    {{ $t(sessionQuery.error.value.userMessage) }}
  </UIError>
  <template v-else-if="session == null">
    <p role="alert">
      {{ $t({ en: 'Your sign-in session is unavailable. Sign in again.', zh: '登录状态已失效，请重新登录。' }) }}
    </p>
    <UIButton size="large" @click="signIn">{{ $t({ en: 'Sign in again', zh: '重新登录' }) }}</UIButton>
  </template>
  <template v-else>
    <div class="flex items-center justify-between gap-3">
      <AccountSummary :account="session.user">
        <div class="text-sm text-grey-800">ID: {{ session.user.id }}</div>
      </AccountSummary>
      <UIButton class="shrink-0" type="white" :disabled="busy" @click="signOut">
        {{ $t({ en: 'Sign out', zh: '退出登录' }) }}
      </UIButton>
    </div>
    <h1 class="mt-3 text-xl font-semibold text-title">{{ $t({ en: 'Sign-in methods', zh: '登录方式' }) }}</h1>
    <UILoading v-if="methodsQuery.isLoading.value" class="self-center" />
    <UIError v-else-if="methodsQuery.error.value != null" :retry="methodsQuery.refetch">
      {{ $t(methodsQuery.error.value.userMessage) }}
    </UIError>
    <template v-else-if="methodsQuery.data.value != null">
      <p v-if="methods.length === 0" class="text-grey-900">
        {{ $t({ en: 'No third-party sign-in methods linked.', zh: '尚未绑定第三方登录方式。' }) }}
      </p>
      <div
        v-for="method in methods"
        :key="method.identityRef"
        class="flex items-center justify-between gap-3 border-t border-grey-400 pt-3"
      >
        <IdentityDetails :identity="method" />
        <UIButton
          type="white"
          class="shrink-0"
          :disabled="busy || !method.removable"
          @click="$emit('start', { type: 'removeIdentity', identityRef: method.identityRef })"
        >
          {{ $t({ en: 'Remove', zh: '移除' }) }}
        </UIButton>
      </div>
      <p v-if="methods.some((m) => !m.removable)" class="text-sm text-grey-900">
        {{
          $t({
            en: 'Keep at least one available third-party sign-in method.',
            zh: '至少需要保留一种可用的第三方登录方式。'
          })
        }}
      </p>
      <UIPagination
        v-if="pageCount > 1 && !busy"
        class="flex-wrap justify-center"
        :current="page"
        :total="pageCount"
        @update:current="changePage"
      />
    </template>
    <UIButton size="large" icon="plus" :disabled="busy" @click="$emit('start', { type: 'addIdentity' })">
      {{ $t({ en: 'Add a sign-in method', zh: '添加登录方式' }) }}
    </UIButton>
  </template>
</template>
