<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { UIButton, UIDropdown, UIFullWidthButton, UIIcon } from '@/components/ui'
import logoUrl from '@/components/account/sign-in/logo.svg'
import PrototypeIdentity from './PrototypeIdentity.vue'
import PrototypeMethods from './PrototypeMethods.vue'
import PrototypePermissions from './PrototypePermissions.vue'
import { getProvider, providers } from './data'
import type { PrototypeModel } from './use-prototype'

const props = defineProps<{ model: PrototypeModel }>()
const { state, account, target, provider, pendingProvider, purposeText, cancelText, title, isMini } = props.model
const moreVisible = ref(false)
const usernameInput = ref<HTMLInputElement | null>(null)
const displayNameInput = ref<HTMLInputElement | null>(null)
const backLabel = computed(() => {
  if (['launch', 'waiting', 'result'].includes(state.screen)) return '其他验证方式'
  if (state.screen === 'password' && state.purpose === 'login') return '返回登录首页'
  if (state.screen === 'consent' && state.operation === 'login') return '返回登录首页'
  return '返回上一步'
})
const showBack = computed(
  () => !['login', 'methods', 'terminal', 'settings', 'recover', 'destination'].includes(state.screen)
)
const showCancel = computed(
  () =>
    !['consent', 'methods', 'settings', 'terminal', 'recover', 'destination', 'launch', 'waiting'].includes(
      state.screen
    )
)
const missingProfile = computed(() => state.pendingProvider === 'wechat' && isMini.value)
const showPairingDetails = computed(
  () => !state.localAttempt && !state.lostCode && ['pending', 'paired', 'succeeded'].includes(state.attempt)
)
const fieldClass =
  'h-12 w-full min-w-0 rounded-lg border border-grey-500 bg-white px-3 text-base text-title focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turquoise-600'
function chooseOther() {
  state.chooseOtherAccount = true
}
function create() {
  props.model.navigate('create')
}
function retryVerification() {
  moreVisible.value = false
  state.purpose = state.operation === 'unlink' ? 'unlink' : 'verify'
  props.model.navigate('verify')
}
function otherMethods() {
  moreVisible.value = false
  props.model.changeMethod()
}
function signOut() {
  state.account = null
  state.chooseOtherAccount = false
  state.operation = 'login'
  state.isOAuth = false
  state.screen = 'login'
  state.notice = ''
}
function retryAttempt() {
  props.model.retry()
  moreVisible.value = false
}
function verifyOther() {
  state.fixedTarget = false
  props.model.navigate('verify')
}
function confirmSwitch() {
  state.account = state.target
  props.model.continueAccount()
}
function changeAccount() {
  state.chooseOtherAccount = true
  props.model.navigate('login')
}
function returnProduct() {
  state.outcome = 'allowed'
  state.screen = 'destination'
}
async function submitProfile() {
  props.model.createAccount()
  if (state.usernameError === '' && state.displayNameError === '') return
  // Wait for the expanded profile fields and their validation feedback to render.
  await nextTick()
  if (state.usernameError !== '') usernameInput.value?.focus()
  else displayNameInput.value?.focus()
}
</script>

<template>
  <div class="flex w-full flex-col gap-5">
    <div
      v-if="state.lostCaller"
      class="flex items-start gap-2 rounded-lg bg-yellow-100 p-3 text-sm/6 text-yellow-700"
      role="status"
    >
      <UIIcon type="warning" class="mt-1 h-4 w-4 shrink-0" /><span
        >暂时无法向 {{ state.product }} 授权，仍可继续完成账号操作。</span
      >
    </div>
    <div v-if="showBack" class="flex min-h-8 items-center justify-between gap-2">
      <button
        v-radar="{
          name: 'back-button',
          label: backLabel,
          desc: ''
        }"
        type="button"
        class="back-link inline-flex min-h-9 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-lg/6 text-grey-800 hover:text-turquoise-700"
        @click="['launch', 'waiting', 'result'].includes(state.screen) ? model.changeMethod() : model.back()"
      >
        <svg
          class="h-4 w-4 rotate-180"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M6.33325 4L10.3333 8L6.33325 12"
            stroke="currentColor"
            stroke-width="1.07"
            stroke-linecap="round"
            stroke-linejoin="round"
          /></svg
        >{{ backLabel }}
      </button>
      <UIDropdown v-model:visible="moreVisible" trigger="click" placement="bottom-end">
        <template #trigger
          ><UIButton
            v-radar="{ name: 'more-button', label: '更多选项', desc: '' }"
            type="white"
            shape="square"
            icon="more"
            size="small"
        /></template>
        <div class="flex min-w-45 flex-col gap-1 p-2">
          <UIButton v-if="['link', 'unlink'].includes(state.screen)" type="white" @click="retryVerification"
            >重新验证账号</UIButton
          ><UIButton
            v-if="['launch', 'waiting', 'result'].includes(state.screen) && !state.providerDisabled"
            type="white"
            @click="retryAttempt"
            >重新发起验证</UIButton
          ><UIButton type="white" @click="otherMethods">改用其他登录方式</UIButton>
        </div>
      </UIDropdown>
    </div>
    <div
      v-if="state.notice !== ''"
      class="flex items-start gap-2 rounded-lg border border-turquoise-300 bg-turquoise-100 p-3 text-sm/6 text-turquoise-700"
      role="status"
    >
      <UIIcon type="info" class="mt-1 h-4 w-4 shrink-0" /><span>{{ state.notice }}</span>
    </div>

    <template v-if="state.screen === 'login'">
      <div class="mb-3 flex flex-col items-center pt-8 text-center">
        <img :src="logoUrl" alt="" class="mb-3 h-16 w-16" />
        <h2 class="m-0 text-2xl font-semibold text-title">XBuilder</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">
          {{ state.isOAuth ? `登录后继续前往 ${state.product}` : '登录你的 XBuilder 账号' }}
        </p>
      </div>
      <template v-if="state.account != null && !state.chooseOtherAccount">
        <PrototypeIdentity centered :name="account.name" :username="account.username" :initial="account.initial" />
        <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary @click="model.continueAccount"
          ><span class="text-base">使用当前账号继续</span></UIFullWidthButton
        >
        <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" @click="chooseOther"
          ><span class="text-base">使用其他账号</span></UIFullWidthButton
        >
      </template>
      <PrototypeMethods v-else :mini="isMini" @select="model.startProvider" @password="model.openPassword" />
    </template>

    <template v-else-if="state.screen === 'password'">
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">{{ title }}</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">
          {{
            state.purpose === 'login'
              ? '使用管理员分配的用户名和密码。'
              : '使用目标账号的密码，验证你对该账号的控制权。'
          }}
        </p>
      </div>
      <PrototypeIdentity
        v-if="state.fixedTarget"
        heading="需要验证的账号"
        :name="target.name"
        :username="target.username"
        :initial="target.initial"
      />
      <form class="flex flex-col gap-4" @submit.prevent="model.submitPassword">
        <label v-if="!state.fixedTarget" class="flex flex-col gap-2 text-sm text-title"
          >用户名<input
            v-model="state.passwordUsername"
            :class="fieldClass"
            name="username"
            autocomplete="username"
            placeholder="输入用户名"
            :aria-invalid="state.passwordError !== ''"
        /></label>
        <label class="flex flex-col gap-2 text-sm text-title"
          >密码<span class="relative block"
            ><input
              v-model="state.password"
              :class="[fieldClass, 'pr-12']"
              :type="state.showPassword ? 'text' : 'password'"
              name="password"
              autocomplete="current-password"
              placeholder="输入密码"
              :aria-invalid="state.passwordError !== ''"
              :aria-describedby="state.passwordError !== '' ? 'password-error' : ''" /><button
              v-radar="{ name: 'toggle-password', label: state.showPassword ? '隐藏密码' : '显示密码', desc: '' }"
              type="button"
              class="absolute top-0 right-0 flex h-12 w-12 cursor-pointer items-center justify-center border-0 bg-transparent text-grey-800"
              @click="state.showPassword = !state.showPassword"
            >
              <UIIcon :type="state.showPassword ? 'eyeSlash' : 'eye'" class="h-5 w-5" /></button></span
        ></label>
        <p v-if="state.passwordError !== ''" id="password-error" class="m-0 text-sm text-red-600" role="alert">
          {{ state.passwordError }}
        </p>
        <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary html-type="submit"
          ><span class="text-base">{{ state.purpose === 'login' ? '登录' : '验证账号' }}</span></UIFullWidthButton
        >
      </form>
    </template>

    <template v-else-if="state.screen === 'choose'">
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">创建或绑定账号</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">这个{{ pendingProvider.label }}账号尚未绑定 XBuilder 账号。</p>
      </div>
      <section class="flex items-center gap-3 rounded-lg border border-grey-400 bg-grey-200 p-4">
        <img :src="pendingProvider.logo" alt="" class="h-9 w-9" />
        <div>
          <strong class="text-sm font-medium text-title">已验证的{{ pendingProvider.label }}账号</strong>
          <p v-if="!missingProfile" class="m-0 mt-1 text-sm text-hint-1">{{ pendingProvider.identity }}</p>
          <p v-else class="m-0 mt-1 text-xs/5 text-hint-1">刚刚在主小程序中完成验证</p>
        </div>
      </section>
      <p class="m-0 text-sm/6 text-hint-1">
        第一次使用可以创建账号。已有 XBuilder 账号？验证后绑定，继续使用原来的账号。
      </p>
      <div class="flex flex-col gap-3">
        <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary @click="create"
          ><span class="text-base">创建新账号</span></UIFullWidthButton
        ><UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" @click="model.bindExisting()"
          ><span class="text-base">绑定到已有账号</span></UIFullWidthButton
        >
      </div>
    </template>

    <template v-else-if="state.screen === 'create'">
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">创建新账号</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">{{ pendingProvider.label }}账号将绑定到新创建的 XBuilder 账号。</p>
      </div>
      <PrototypeIdentity
        :name="state.displayName || 'Rowan'"
        :username="state.username || 'rowan'"
        :initial="(state.displayName || 'R').charAt(0).toUpperCase()"
        :tone="state.avatar === 'default' ? 'turquoise' : 'purple'"
        detail="新账号的初始资料"
      />
      <button
        v-radar="{ name: 'customize-profile', label: state.customize ? '收起自定义信息' : '自定义账号信息', desc: '' }"
        type="button"
        class="inline-flex min-h-9 cursor-pointer items-center gap-1 self-start border-0 bg-transparent p-0 text-sm text-turquoise-700"
        :aria-expanded="state.customize"
        @click="state.customize = !state.customize"
      >
        {{ state.customize ? '收起自定义信息' : '自定义账号信息'
        }}<UIIcon type="arrowDown" class="h-4 w-4" :class="state.customize ? 'rotate-180' : null" />
      </button>
      <form class="flex flex-col gap-4" @submit.prevent="submitProfile">
        <template v-if="state.customize">
          <label class="flex flex-col gap-2 text-sm text-title"
            >用户名<input
              ref="usernameInput"
              v-model="state.username"
              v-radar="{ name: 'new-username-input', label: '用户名', desc: '' }"
              :class="fieldClass"
              name="new-username"
              autocomplete="username"
              maxlength="32"
              :aria-invalid="state.usernameError !== ''"
              :aria-describedby="state.usernameError !== '' ? 'username-error' : ''"
            /><span v-if="state.usernameError !== ''" id="username-error" class="text-xs/5 text-red-600">{{
              state.usernameError
            }}</span></label
          >
          <label class="flex flex-col gap-2 text-sm text-title"
            >显示名<input
              ref="displayNameInput"
              v-model="state.displayName"
              v-radar="{ name: 'display-name-input', label: '显示名', desc: '' }"
              :class="fieldClass"
              name="display-name"
              autocomplete="nickname"
              maxlength="50"
              :aria-invalid="state.displayNameError !== ''"
              :aria-describedby="state.displayNameError !== '' ? 'display-name-error' : ''"
            /><span v-if="state.displayNameError !== ''" id="display-name-error" class="text-xs text-red-600">{{
              state.displayNameError
            }}</span></label
          >
          <fieldset class="m-0 flex flex-wrap gap-3 border-0 p-0">
            <legend class="mb-2 text-sm text-title">头像</legend>
            <label class="flex cursor-pointer items-center gap-2 rounded-lg border border-grey-400 p-3 text-sm"
              ><input v-model="state.avatar" type="radio" value="default" name="avatar" />默认头像</label
            ><label
              v-if="!missingProfile"
              class="flex cursor-pointer items-center gap-2 rounded-lg border border-grey-400 p-3 text-sm"
              ><input v-model="state.avatar" type="radio" value="provider" name="avatar" />第三方头像</label
            >
          </fieldset>
        </template>
        <p v-if="state.account != null" class="m-0 rounded-lg bg-yellow-100 p-3 text-sm/6 text-yellow-700">
          创建后将退出当前账号 @{{ account.username }}，并登录新账号。
        </p>
        <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary html-type="submit"
          ><span class="text-base">创建账号并登录</span></UIFullWidthButton
        >
      </form>
    </template>

    <template v-else-if="state.screen === 'target'">
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">选择要绑定的账号</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">将{{ pendingProvider.label }}账号绑定到哪个 XBuilder 账号？</p>
      </div>
      <PrototypeIdentity
        heading="当前登录账号"
        :name="account.name"
        :username="account.username"
        :initial="account.initial"
      />
      <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary @click="model.bindExisting(true)"
        ><span class="text-base">绑定到当前账号</span></UIFullWidthButton
      >
      <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" @click="verifyOther"
        ><span class="text-base">验证其他已有账号</span></UIFullWidthButton
      >
    </template>

    <template v-else-if="state.screen === 'verify'">
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">验证账号</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">
          {{
            state.operation === 'unlink'
              ? '解绑前，请验证你对当前账号的控制权。'
              : '使用已有的登录方式，验证你要绑定的 XBuilder 账号。'
          }}
        </p>
      </div>
      <PrototypeIdentity
        v-if="state.fixedTarget"
        heading="需要验证的账号"
        :name="target.name"
        :username="target.username"
        :initial="target.initial"
      />
      <PrototypeMethods verify :mini="isMini" @select="model.startProvider" @password="model.openPassword" />
    </template>

    <template v-else-if="state.screen === 'switch'">
      <h2 class="m-0 text-2xl font-semibold text-title">要切换账号吗？</h2>
      <PrototypeIdentity
        heading="刚刚验证的 XBuilder 账号"
        :name="target.name"
        :username="target.username"
        :initial="target.initial"
        tone="purple"
      />
      <PrototypeIdentity
        heading="切换后将退出的账号"
        :name="account.name"
        :username="account.username"
        :initial="account.initial"
        tone="yellow"
      />
      <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary @click="confirmSwitch"
        ><span class="text-base">切换到 @{{ target.username }}</span></UIFullWidthButton
      >
      <button
        type="button"
        class="min-h-10 cursor-pointer border-0 bg-transparent text-sm text-grey-800 hover:text-turquoise-700"
        @click="changeAccount"
      >
        改用其他登录方式
      </button>
    </template>

    <template v-else-if="state.screen === 'link'">
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">要绑定这个{{ pendingProvider.label }}账号吗？</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">请核对待绑定的第三方账号与目标 XBuilder 账号。</p>
      </div>
      <section
        class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3 rounded-lg border border-grey-400 bg-grey-200 p-4 text-center"
        aria-label="账号绑定关系"
      >
        <p class="m-0 text-xs text-hint-1">待绑定的第三方账号</p>
        <p class="col-start-3 m-0 text-xs text-hint-1">目标 XBuilder 账号</p>
        <img :src="pendingProvider.logo" alt="" class="row-start-2 mx-auto h-12 w-12" />
        <UIIcon type="plus" class="col-start-2 row-start-2 h-5 w-5 text-grey-700" />
        <div
          class="col-start-3 row-start-2 mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-turquoise-300 text-xl text-turquoise-700"
        >
          {{ target.initial }}
        </div>
        <div class="row-start-3 min-w-0 self-start">
          <strong class="text-sm font-medium text-title">{{ pendingProvider.label }}</strong>
          <p class="m-0 mt-1 break-words text-xs/5 text-hint-1">
            {{ missingProfile ? '已在 XBuilder 主小程序中验证' : pendingProvider.identity }}
          </p>
        </div>
        <div class="col-start-3 row-start-3 min-w-0 self-start">
          <strong class="break-words text-sm font-medium text-title">{{ target.name }}</strong>
          <p class="m-0 mt-1 break-all text-xs/5 text-hint-1">@{{ target.username }}</p>
        </div>
      </section>
      <p
        v-if="state.account != null && state.account !== state.target"
        class="m-0 rounded-lg bg-yellow-100 p-3 text-sm/6 text-yellow-700"
      >
        绑定后将退出 @{{ account.username }}，并切换到 @{{ target.username }}。
      </p>
      <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary @click="model.confirmLink"
        ><span class="text-base">{{ state.operation === 'login' ? '绑定并登录' : '确认绑定' }}</span></UIFullWidthButton
      >
    </template>

    <template v-else-if="state.screen === 'consent'">
      <div class="flex items-center gap-3">
        <img :src="logoUrl" alt="" class="h-10 w-10" />
        <strong class="text-base font-semibold text-title">XBuilder 账号</strong>
      </div>
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">{{ title }}</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">
          {{
            state.existingGrant
              ? '你已允许此应用访问所需资料，请确认使用的账号。'
              : '请确认使用的账号和本次请求的权限。'
          }}
        </p>
      </div>
      <PrototypePermissions v-if="!state.existingGrant" :extra="state.extraScope" :product="state.product" />
      <PrototypeIdentity
        heading="当前账号"
        :name="account.name"
        :username="account.username"
        :initial="account.initial"
      />
      <section
        v-if="state.existingGrant"
        class="flex items-center gap-3 rounded-lg border border-grey-400 bg-grey-200 p-4"
      >
        <span
          class="flex h-10 w-10 items-center justify-center rounded-lg bg-purple-200 text-lg font-semibold text-purple-700"
          >X</span
        >
        <div>
          <strong class="text-base text-title">{{ state.product }}</strong>
          <p class="m-0 mt-1 text-xs text-hint-1">已有授权可用于本次访问</p>
        </div>
      </section>
      <div class="flex flex-col gap-3">
        <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary @click="model.finish(true)"
          ><span class="text-base">{{
            state.existingGrant ? `使用 @${account.username} 继续访问` : '允许访问'
          }}</span></UIFullWidthButton
        ><UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" @click="model.finish(false)"
          ><span class="text-base">{{ state.existingGrant ? '取消登录' : '拒绝访问' }}</span></UIFullWidthButton
        >
      </div>
      <p v-if="state.committed !== ''" class="m-0 text-xs/5 text-hint-1">
        {{ state.committed }}拒绝本次授权不会撤销已完成的账号操作。
      </p>
      <button
        type="button"
        class="min-h-9 cursor-pointer border-0 bg-transparent text-sm text-grey-800 hover:text-turquoise-700"
        @click="changeAccount"
      >
        使用其他账号
      </button>
    </template>

    <template v-else-if="state.screen === 'methods'">
      <div class="flex items-center justify-between gap-2">
        <h2 class="m-0 text-2xl font-semibold text-title">已绑定的账号</h2>
        <UIButton type="white" size="small" @click="signOut">退出登录</UIButton>
      </div>
      <PrototypeIdentity :name="account.name" :username="account.username" :initial="account.initial" />
      <div class="flex flex-col divide-y divide-grey-400 border-y border-grey-400">
        <div v-for="method in state.methods" :key="method.provider" class="flex items-center gap-3 py-4">
          <img :src="getProvider(method.provider).logo" alt="" class="h-7 w-7 shrink-0" />
          <div class="min-w-0 flex-1">
            <p class="m-0 text-sm font-medium text-title">
              {{ getProvider(method.provider).label
              }}<span class="ml-2 font-normal text-grey-800">{{ method.identity }}</span>
            </p>
            <p class="m-0 mt-1 text-xs text-hint-1">绑定于 {{ method.date }}</p>
          </div>
          <UIButton
            v-radar="{
              name: 'unlink-button',
              label: `解绑 ${getProvider(method.provider).label}`,
              desc: '先验证当前账号，再确认解绑',
              attrs: { name: method.provider }
            }"
            type="white"
            size="small"
            @click="model.removeMethod(method.provider)"
            >解绑</UIButton
          >
        </div>
      </div>
      <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary @click="model.addMethod"
        ><span class="text-base">＋ 绑定第三方账号</span></UIFullWidthButton
      >
      <p class="m-0 text-xs/5 text-hint-1">解绑后需要保留至少一个可用于登录的第三方账号。</p>
    </template>

    <template v-else-if="state.screen === 'add'">
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">绑定第三方账号</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">选择要绑定到 @{{ account.username }} 的第三方账号。</p>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <button
          v-for="item in providers"
          :key="item.name"
          v-radar="{ name: 'bind-provider-button', label: `绑定${item.label}`, desc: '', attrs: { name: item.name } }"
          type="button"
          class="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-grey-500 bg-white px-4 text-sm text-title transition-colors hover:border-turquoise-400 hover:bg-turquoise-100 disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="state.providerDisabled && item.name === 'wechat'"
          @click="model.startProvider(item.name)"
        >
          <img :src="item.logo" alt="" class="h-6 w-6" />{{ item.label }}
        </button>
      </div>
    </template>

    <template v-else-if="state.screen === 'unlink'">
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">
          要解绑这个 {{ getProvider(state.removeProvider).label }} 账号吗？
        </h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">解绑后，将无法再用此第三方账号登录 @{{ account.username }}。</p>
      </div>
      <section class="rounded-lg border border-grey-400 p-4">
        <p class="m-0 mb-3 text-xs text-hint-1">待解绑的账号</p>
        <div class="flex items-center gap-3">
          <img :src="getProvider(state.removeProvider).logo" alt="" class="h-8 w-8" /><strong class="text-sm text-title"
            >{{ getProvider(state.removeProvider).label }} · {{ getProvider(state.removeProvider).identity }}</strong
          >
        </div>
      </section>
      <div>
        <h3 class="m-0 mb-3 text-sm font-medium text-title">仍可用于登录的账号</h3>
        <div
          v-for="method in state.methods.filter((item) => item.provider !== state.removeProvider)"
          :key="method.provider"
          class="flex items-center gap-2 py-2 text-sm text-text"
        >
          <img :src="getProvider(method.provider).logo" alt="" class="h-5 w-5" />{{
            getProvider(method.provider).label
          }}
          · {{ method.identity }}<UIIcon type="check" class="ml-auto h-4 w-4 text-turquoise-700" />
        </div>
      </div>
      <p class="m-0 text-xs/5 text-hint-1">解绑不会退出已登录的应用，也不会撤销已有授权。</p>
      <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary @click="model.confirmUnlink"
        ><span class="text-base">解除绑定</span></UIFullWidthButton
      >
    </template>

    <template v-else-if="state.screen === 'launch' || state.screen === 'waiting'">
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">{{ title }}</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">
          {{
            state.lostCode
              ? '页面重新加载后无法再次显示原校验码。如果已经输入校验码，可以先检查结果。'
              : state.attempt === 'expired'
                ? '请重新发起验证，或改用其他验证方式。'
                : purposeText
          }}
        </p>
      </div>
      <p v-if="state.localAttempt" class="m-0 text-sm/6 text-hint-1">请完成微信验证后返回，或检查当前验证进度。</p>
      <template v-if="showPairingDetails">
        <div class="flex items-center gap-3">
          <img :src="provider.logo" alt="" class="h-8 w-8" /><span class="text-base font-medium text-title">{{
            provider.label
          }}</span>
        </div>
        <p class="m-0 text-sm/6 text-hint-1">
          {{
            state.provider === 'wechat'
              ? '打开 XBuilder 主小程序，核对请求并输入下方校验码。验证后请回到此页面。'
              : '复制链接到系统浏览器打开，核对请求并输入下方校验码。验证后请回到此页面。'
          }}
        </p>
        <div
          v-if="state.attempt === 'pending'"
          class="relative rounded-lg border border-turquoise-300 bg-turquoise-100 px-4 py-5 text-center"
        >
          <button
            v-radar="{ name: 'copy-pairing-code', label: '复制校验码', desc: '复制发起入口显示的校验码' }"
            type="button"
            class="absolute top-3 right-3 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-turquoise-700 hover:text-turquoise-600"
            :title="state.codeCopied ? '校验码已复制' : '复制校验码'"
            @click="model.copyCode"
          >
            <UIIcon :type="state.codeCopied ? 'check' : 'copy'" class="h-4 w-4" />
          </button>
          <p class="m-0 text-xs text-turquoise-700">校验码</p>
          <p class="m-0 mt-2 font-mono text-[28px]/10 font-semibold tracking-[0.12em] text-title">{{ state.code }}</p>
        </div>
        <p v-else class="m-0 flex items-center gap-2 rounded-lg bg-grey-300 p-3 text-sm text-grey-900">
          <UIIcon type="check" class="h-4 w-4" />{{
            state.attempt === 'succeeded' ? '验证已完成，请检查并核对结果。' : '已配对，请在协助入口继续验证。'
          }}
        </p>
        <button
          v-radar="{ name: 'check-verification-result', label: '检查结果', desc: '刷新当前验证进度' }"
          type="button"
          class="inline-flex min-h-9 w-fit cursor-pointer items-center gap-2 self-center border-0 bg-transparent p-0 text-sm text-turquoise-700 hover:text-turquoise-600"
          @click="model.checkResult"
        >
          <UIIcon type="reload" class="h-4 w-4" />检查结果
        </button>
        <UIFullWidthButton
          v-if="state.provider === 'wechat'"
          class="h-auto! min-h-12 px-3! py-3!"
          primary
          @click="model.showAssistant"
          ><span class="text-base">打开 XBuilder 主小程序</span></UIFullWidthButton
        >
        <UIFullWidthButton v-else class="h-auto! min-h-12 px-3! py-3!" primary @click="model.copyLink"
          ><span class="inline-flex items-center gap-2 text-base"
            ><UIIcon :type="state.copied ? 'check' : 'copy'" class="h-4 w-4" />{{
              state.copied ? '认证链接已复制' : '复制认证链接'
            }}</span
          ></UIFullWidthButton
        >
        <p v-if="state.copyFailed" class="m-0 text-xs/5 text-red-600" role="alert">未能复制链接，请重试。</p>
      </template>
      <div class="flex flex-col gap-3">
        <button
          v-if="!showPairingDetails && state.attempt !== 'expired'"
          v-radar="{ name: 'check-verification-result', label: '检查结果', desc: '刷新当前验证进度' }"
          type="button"
          class="inline-flex min-h-9 w-fit cursor-pointer items-center gap-2 self-center border-0 bg-transparent p-0 text-sm text-turquoise-700 hover:text-turquoise-600"
          @click="model.checkResult"
        >
          <UIIcon type="reload" class="h-4 w-4" />检查结果
        </button>
        <UIButton
          v-if="state.lostCode || ['expired', 'failed', 'cancelled'].includes(state.attempt)"
          type="white"
          class="h-auto! min-h-12 w-full! px-3! py-3!"
          :disabled="state.providerDisabled"
          @click="model.retry"
          ><span class="text-base">重新发起验证</span></UIButton
        >
        <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" @click="model.cancel"
          ><span class="text-base">{{ cancelText }}</span></UIFullWidthButton
        >
      </div>
    </template>

    <template v-else-if="state.screen === 'result'">
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">使用本次验证结果？</h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">请核对刚刚验证的第三方账号。</p>
      </div>
      <section class="rounded-lg border border-grey-400 bg-grey-200 p-4">
        <p class="m-0 mb-3 text-xs text-hint-1">刚刚验证的第三方账号</p>
        <div class="flex min-w-0 items-center gap-3">
          <img :src="provider.logo" alt="" class="h-9 w-9" />
          <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <strong class="text-base font-medium text-title">{{ provider.label }}</strong>
            <span class="text-sm text-hint-1">
              {{
                state.provider === 'wechat'
                  ? '已在 XBuilder 主小程序中验证'
                  : state.providerResult === 'other'
                    ? 'alex-dev'
                    : provider.identity
              }}
            </span>
          </div>
        </div>
      </section>
      <p class="m-0 text-sm/6 text-hint-1">{{ purposeText }}</p>
      <UIFullWidthButton
        class="h-auto! min-h-12 px-3! py-3!"
        primary
        :disabled="state.providerDisabled"
        @click="model.useResult"
        ><span class="text-base">确认使用</span></UIFullWidthButton
      >
    </template>

    <template v-else-if="state.screen === 'recover'">
      <h2 class="m-0 text-2xl/9 font-semibold text-title">{{ title }}</h2>
      <PrototypeIdentity
        v-if="state.account != null"
        heading="当前账号"
        :name="account.name"
        :username="account.username"
        :initial="account.initial"
      />
      <p class="m-0 text-sm/6 text-hint-1">
        {{ state.committed
        }}{{
          state.linkExpired
            ? '原授权链接已过期，需要从原应用重新发起登录。'
            : '请从原应用继续同一次登录请求，恢复后再确认授权。'
        }}
      </p>
      <p class="m-0 text-xs/5 text-hint-1">已完成的账号操作会保留。</p>
    </template>

    <template v-else-if="state.screen === 'terminal'">
      <div class="flex items-center gap-3">
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-yellow-100 text-yellow-700">
          <UIIcon type="clock" class="h-6 w-6" />
        </span>
        <h2 class="m-0 text-2xl/9 font-semibold text-title">{{ state.terminalTitle }}</h2>
      </div>
      <p class="m-0 text-sm/6 text-hint-1">{{ state.terminalDescription }}</p>
      <UIFullWidthButton v-if="state.canReturn" class="h-auto! min-h-12 px-3! py-3!" primary @click="model.cancel"
        ><span class="text-base">{{ state.isOAuth ? `返回 ${state.product}` : '返回账号页' }}</span></UIFullWidthButton
      >
    </template>

    <template v-else-if="state.screen === 'settings'">
      <h2 class="m-0 text-2xl font-semibold text-title">主小程序设置</h2>
      <PrototypeIdentity
        v-if="state.account != null"
        heading="当前账号"
        :name="account.name"
        :username="account.username"
        :initial="account.initial"
      />
      <p v-else class="m-0 rounded-lg bg-grey-300 p-4 text-sm text-hint-1">尚未登录 XBuilder 账号</p>
      <p class="m-0 text-sm/6 text-hint-1">
        仅退出此小程序中的 XBuilder 账号，不会退出已登录的应用，也不会撤销已有授权。
      </p>
      <UIFullWidthButton
        v-if="state.account != null"
        class="h-auto! min-h-12 px-3! py-3!"
        primary
        @click="state.account = null"
        ><span class="text-base">退出 XBuilder 账号</span></UIFullWidthButton
      >
      <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" @click="returnProduct"
        ><span class="text-base">返回产品模块</span></UIFullWidthButton
      >
    </template>

    <template v-else-if="state.screen === 'destination'">
      <div class="mb-2 self-start rounded bg-purple-100 px-2 py-1 text-xs text-purple-700">产品返回示意 · Demo</div>
      <img :src="logoUrl" alt="XBuilder" class="h-16 w-16" />
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">
          {{
            state.outcome === 'allowed'
              ? `已返回 ${state.product}`
              : state.outcome === 'denied'
                ? '已拒绝本次授权'
                : '已取消本次登录'
          }}
        </h2>
        <p class="m-0 mt-2 text-sm/6 text-hint-1">
          {{
            state.outcome === 'allowed'
              ? '登录完成，回到原来的业务页面。'
              : `你可以在 ${state.product} 中重新发起登录。`
          }}
        </p>
      </div>
      <PrototypeIdentity
        v-if="state.account != null"
        :name="account.name"
        :username="account.username"
        :initial="account.initial"
      />
      <p v-if="state.committed !== ''" class="m-0 rounded-lg bg-turquoise-100 p-3 text-sm/6 text-turquoise-700">
        {{ state.committed }}本次授权决定不会撤销已完成的账号操作。
      </p>
      <UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!" primary @click="model.selectScene(state.scene)"
        ><span class="text-base">重新体验</span></UIFullWidthButton
      >
    </template>

    <div v-if="showCancel" class="mt-1 flex justify-center border-t border-grey-400 pt-3">
      <button
        v-radar="{ name: 'cancel-button', label: cancelText, desc: '' }"
        type="button"
        class="inline-flex min-h-10 w-fit cursor-pointer items-center justify-center rounded-md border-0 bg-transparent px-3 text-sm text-grey-800 transition-colors hover:bg-grey-300 hover:text-title"
        @click="model.cancel"
      >
        {{ cancelText }}
      </button>
    </div>
    <UIFullWidthButton v-if="state.screen === 'recover'" class="h-auto! min-h-12 px-3! py-3!" @click="model.cancel"
      ><span class="text-base">取消本次操作</span></UIFullWidthButton
    >
  </div>
</template>
