<script setup lang="ts">
import { useI18n } from '@/utils/i18n'
import {
  UIButton,
  UIButtonGroup,
  UIButtonGroupItem,
  UIDropdown,
  UIForm,
  UIFormItem,
  UIFullWidthButton,
  UIIcon,
  UIRadio,
  UIRadioGroup,
  UISelect,
  UISelectOption,
  UITextInput
} from '@/components/ui'
import logoUrl from '@/components/account/sign-in/logo.svg'
import pcBackgroundUrl from '@/components/account/sign-in/bg.svg'

import PrototypeMethods from './prototype/PrototypeMethods.vue'
import PrototypeIdentity from './prototype/PrototypeIdentity.vue'
import PrototypePermissions from './prototype/PrototypePermissions.vue'
import PrototypeDestination from './prototype/PrototypeDestination.vue'
import PrototypeProviderModal from './prototype/PrototypeProviderModal.vue'
import PrototypeAccountMethods from './prototype/PrototypeAccountMethods.vue'
import PrototypeLayout from './prototype/PrototypeLayout.vue'
import PrototypeStep from './prototype/PrototypeStep.vue'
import PrototypePassword from './prototype/PrototypePassword.vue'
import { providerDetails } from './prototype/model'
import { usePrototype } from './prototype/usePrototype'

useI18n().setLang('zh')
const {
  screens,
  screen,
  product,
  productName,
  region,
  availableProviders,
  accounts,
  currentAccount,
  account,
  targetAccount,
  bindingAccount,
  destinationAccount,
  authenticationResult,
  pendingProvider,
  passwordMode,
  settingsVisible,
  avatarChoice,
  returnOutcome,
  providerDialogVisible,
  providerDialogProvider,
  removalProvider,
  notice,
  creationForm,
  permissions,
  hasGrant,
  isProductPage,
  authenticationSource,
  verificationOrigin,
  backText,
  accountMethodsMode,
  removableProviders,
  linkPurpose,
  navigate,
  goBack,
  openPassword,
  authorize,
  finishAuthorization,
  confirmSwitch,
  chooseOtherAccount,
  showScreen,
  startProviderVerification,
  cancelProviderDialog,
  cancelVerification,
  openAccountMethods,
  openAddMethod,
  openRemoveMethod,
  confirmRemoveMethod,
  continueProviderDialog,
  signOut,
  submitPassword,
  createAccount,
  confirmLink,
  startProduct,
  setCurrentAccount,
  setRegion,
  setGrant,
  resetDemo
} = usePrototype()
</script>

<template>
  <PrototypeDestination
    v-if="returnOutcome != null"
    :allowed="returnOutcome === 'allowed'"
    :product="product"
    :account="destinationAccount"
    @login="startProduct(product)"
    @product="startProduct"
    @restart="resetDemo"
  />
  <main
    v-else
    class="prototype-page relative flex min-h-screen w-full flex-col items-center justify-center bg-[#eff3fd] bg-center bg-cover bg-no-repeat p-4"
    :style="{ backgroundImage: 'url(' + pcBackgroundUrl + ')' }"
  >
    <div class="absolute top-3 right-3 z-10">
      <UIDropdown v-model:visible="settingsVisible" trigger="click" placement="bottom-end">
        <template #trigger><UIButton type="white" size="small" icon="setting">Demo 设置</UIButton></template>
        <div class="flex max-h-[calc(100dvh-80px)] w-76 flex-col gap-4 overflow-y-auto p-4">
          <div>
            <h2 class="m-0 text-xl font-medium text-title">仅供评审的模拟条件</h2>
            <p class="m-0 mt-1 text-xs text-hint-1">以下设置不属于正式用户流程，不会登录真实账号。</p>
          </div>
          <label class="flex flex-col gap-1 text-hint-1">
            预览正式页面
            <UISelect :value="screen" @update:value="showScreen">
              <UISelectOption v-for="item in screens" :key="item.value" :value="item.value">{{
                item.label
              }}</UISelectOption>
            </UISelect>
          </label>
          <div class="flex flex-col gap-1">
            <span class="text-hint-1">登录区域</span>
            <UIButtonGroup type="text" variant="secondary" :value="region" @update:value="setRegion">
              <UIButtonGroupItem value="domestic">国内</UIButtonGroupItem>
              <UIButtonGroupItem value="overseas">海外</UIButtonGroupItem>
            </UIButtonGroup>
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-hint-1">发起登录的产品</span>
            <UIButtonGroup
              type="text"
              variant="secondary"
              :value="product"
              @update:value="(value) => startProduct(value === 'xatom' ? 'xatom' : 'xbuilder')"
            >
              <UIButtonGroupItem value="xbuilder">XBuilder</UIButtonGroupItem>
              <UIButtonGroupItem value="xatom">XAtom</UIButtonGroupItem>
            </UIButtonGroup>
          </div>
          <label class="flex flex-col gap-1 text-hint-1">
            模拟账号中心登录状态
            <UISelect :value="currentAccount ?? 'none'" @update:value="setCurrentAccount">
              <UISelectOption value="none">未登录</UISelectOption>
              <UISelectOption value="jia">已登录 Jia</UISelectOption>
              <UISelectOption value="alex">已登录 Alex</UISelectOption>
              <UISelectOption value="rowan">已登录 Rowan</UISelectOption>
            </UISelect>
          </label>
          <div v-if="currentAccount != null" class="flex flex-col gap-1">
            <span class="text-hint-1">{{ account.name }} 对 {{ productName }} 的授权</span>
            <span v-if="product === 'xbuilder'" class="text-sm text-hint-1">XBuilder 默认授权，不展示权限确认。</span>
            <UIButtonGroup
              v-else
              type="text"
              variant="secondary"
              :value="hasGrant ? 'granted' : 'new'"
              @update:value="(value) => setGrant(value === 'granted')"
            >
              <UIButtonGroupItem value="new">首次授权</UIButtonGroupItem>
              <UIButtonGroupItem value="granted">已授权</UIButtonGroupItem>
            </UIButtonGroup>
          </div>
          <label class="flex flex-col gap-1 text-hint-1">
            模拟第三方认证结果
            <UISelect
              :value="authenticationResult"
              @update:value="
                (value) =>
                  (authenticationResult = value === 'alex' || value === 'rowan' || value === 'unbound' ? value : 'jia')
              "
            >
              <UISelectOption value="jia">已有账号 · Jia Lin</UISelectOption>
              <UISelectOption value="alex">其他账号 · Alex Chen</UISelectOption>
              <UISelectOption value="rowan">已有账号 · Rowan</UISelectOption>
              <UISelectOption value="unbound">未绑定的身份 · Rowan</UISelectOption>
            </UISelect>
          </label>
          <p class="m-0 text-xs text-hint-1">
            XAtom 授权按账号保存在本浏览器。重置预览会清除授权和登录方式的模拟修改。
          </p>
          <p class="m-0 text-xs text-hint-1">
            密码演示：用户名可用 qq-04a48db3648af7a1、alex_c、rowan，密码填写任意非空内容。
          </p>
          <UIButton type="white" @click="resetDemo">重置预览</UIButton>
        </div>
      </UIDropdown>
    </div>

    <PrototypeLayout :product="isProductPage" :center-content="isProductPage && currentAccount == null">
      <div v-if="isProductPage" class="mb-10 flex shrink-0 flex-col items-center">
        <img :src="logoUrl" :alt="productName" class="mb-3 w-18" />
        <h2 class="m-0 text-[24px]/7 font-semibold text-title">{{ productName }}</h2>
      </div>
      <a
        v-else
        v-radar="{ name: 'account-back-link', label: backText, desc: 'Return to the named account step or product' }"
        href="#"
        class="mb-4 inline-flex shrink-0 items-center gap-1 self-start text-lg/6 text-grey-800 no-underline transition-colors duration-200 hover:text-primary-600"
        @click.prevent="goBack"
      >
        <svg
          class="rotate-180"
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
          />
        </svg>
        {{ backText }}
      </a>
      <p
        v-if="notice != null"
        role="alert"
        class="m-0 mb-3 shrink-0 rounded-md bg-grey-300 px-3 py-2 text-sm text-text"
      >
        {{ notice }}
      </p>
      <PrototypeAccountMethods
        v-if="accountMethodsMode != null"
        :mode="accountMethodsMode"
        :account="account"
        :remove-provider="removalProvider"
        :providers="availableProviders"
        @back="goBack"
        @sign-out="signOut"
        @add="openAddMethod"
        @select="startProviderVerification"
        @remove="openRemoveMethod"
        @confirm-remove="confirmRemoveMethod"
      />
      <template v-else-if="screen === 'login' || screen === 'accountLogin'">
        <div v-if="screen === 'login' && currentAccount != null && !passwordMode" class="my-auto flex flex-col gap-3">
          <PrototypeIdentity centered :name="account.name" :initial="account.initial" :tone="account.tone" />
          <UIFullWidthButton primary @click="authorize">继续使用当前账号</UIFullWidthButton>
          <UIFullWidthButton @click="chooseOtherAccount">切换其他账号登录</UIFullWidthButton>
        </div>
        <PrototypePassword v-else-if="passwordMode" title="使用账号密码登录" @submit="submitPassword" />
        <template v-else>
          <div v-if="screen === 'accountLogin'" class="mb-5 shrink-0">
            <h2 class="m-0 text-2xl font-semibold text-title">登录其他账号</h2>
            <p class="m-0 mt-2 text-sm text-hint-1">使用 XBuilder 账号继续前往 {{ productName }}。</p>
          </div>
          <PrototypeMethods
            :class="isProductPage ? 'flex-[0_1_auto]!' : null"
            :providers="availableProviders"
            @select="startProviderVerification"
            @password="openPassword"
          />
        </template>
      </template>

      <template v-else-if="screen === 'verify' || screen === 'removeVerify'">
        <PrototypePassword
          v-if="passwordMode"
          :title="screen === 'removeVerify' ? '移除前验证身份' : '验证已有账号'"
          verify
          @submit="submitPassword"
        >
          <template v-if="screen === 'removeVerify'">
            <PrototypeIdentity
              heading="待验证的 XBuilder 账号"
              :name="account.name"
              :username="account.username"
              :initial="account.initial"
              :tone="account.tone"
            />
            <p class="m-0 text-sm text-hint-1">移除前，请使用此账号已有的登录方式进行验证。</p>
          </template>
          <PrototypeIdentity
            v-else
            heading="待绑定身份"
            :platform="providerDetails[pendingProvider].label"
            name="Rowan"
            initial="R"
            tone="purple"
          />
        </PrototypePassword>
        <div v-else class="flex min-h-0 flex-1 flex-col gap-4">
          <h2 class="m-0 shrink-0 text-2xl font-semibold text-title">
            {{ screen === 'removeVerify' ? '移除前验证身份' : '验证已有账号' }}
          </h2>
          <template v-if="screen === 'removeVerify'">
            <PrototypeIdentity
              class="shrink-0"
              heading="待验证的 XBuilder 账号"
              :name="account.name"
              :username="account.username"
              :initial="account.initial"
              :tone="account.tone"
            />
            <p class="m-0 shrink-0 text-sm text-hint-1">移除前，请使用此账号已有的登录方式进行验证。</p>
          </template>
          <PrototypeIdentity
            v-else
            class="shrink-0"
            heading="待绑定身份"
            :platform="providerDetails[pendingProvider].label"
            name="Rowan"
            initial="R"
            tone="purple"
          />
          <PrototypeMethods
            verify
            class="mt-2"
            :providers="screen === 'removeVerify' ? removableProviders : availableProviders"
            @select="startProviderVerification"
            @password="openPassword"
          />
          <a
            v-if="screen === 'removeVerify'"
            v-radar="{
              name: 'cancel-removal-link',
              label: '取消移除',
              desc: 'Return to the linked login methods without removing one'
            }"
            href="#"
            class="inline-flex shrink-0 self-center text-lg/6 text-grey-800 no-underline hover:text-primary-600"
            @click.prevent="openAccountMethods"
            >取消移除</a
          >
        </div>
      </template>

      <PrototypeStep v-else-if="screen === 'waiting'">
        <h2 class="m-0 text-2xl font-semibold text-title">等待验证</h2>
        <PrototypeIdentity
          v-if="verificationOrigin === 'addMethod' || verificationOrigin === 'removeVerify'"
          heading="当前账号"
          :name="account.name"
          :username="account.username"
          :initial="account.initial"
          :tone="account.tone"
        />
        <p class="m-0 text-base text-hint-1">请在 {{ providerDetails[providerDialogProvider].label }} 完成验证。</p>
        <template #actions>
          <UIFullWidthButton
            v-radar="{
              name: 'refresh-verification-button',
              label: '刷新状态',
              desc: 'Check the simulated verification result'
            }"
            primary
            @click="providerDialogVisible = true"
          >
            <span class="inline-flex items-center gap-2"><UIIcon type="rotate" class="h-5 w-5" />刷新状态</span>
          </UIFullWidthButton>
          <UIFullWidthButton @click="cancelVerification">{{
            verificationOrigin === 'removeVerify'
              ? '取消移除'
              : verificationOrigin === 'addMethod'
                ? '取消绑定'
                : '取消登录'
          }}</UIFullWidthButton>
        </template>
      </PrototypeStep>

      <PrototypeStep v-else-if="screen === 'switchAccount'">
        <h2 class="m-0 text-2xl font-semibold text-title">要切换账号吗？</h2>
        <div class="flex flex-col gap-3">
          <PrototypeIdentity
            :heading="'刚刚通过 ' + authenticationSource + ' 验证的账号'"
            :name="targetAccount.name"
            :username="targetAccount.username"
            :initial="targetAccount.initial"
            :tone="targetAccount.tone"
          />
          <PrototypeIdentity
            heading="切换后将退出的账号"
            :name="account.name"
            :username="account.username"
            :initial="account.initial"
            :tone="account.tone"
          />
        </div>
        <p class="m-0 text-sm text-hint-1">切换将结束此浏览器中的原账号会话，已绑定的登录方式保持不变。</p>
        <template #actions>
          <UIFullWidthButton
            v-radar="{
              name: 'confirm-account-switch',
              label: '切换到 ' + targetAccount.username,
              desc: 'Confirm switching the central account session'
            }"
            primary
            @click="confirmSwitch"
            >切换到 @{{ targetAccount.username }}</UIFullWidthButton
          >
          <UIFullWidthButton @click="startProduct(product)">取消登录</UIFullWidthButton>
        </template>
      </PrototypeStep>

      <PrototypeStep v-else-if="screen === 'choose'">
        <h2 class="m-0 text-2xl font-semibold text-title">创建或绑定账号</h2>
        <div>
          <PrototypeIdentity
            heading="默认使用你的头像和昵称信息"
            :platform="providerDetails[pendingProvider].label"
            name="Rowan"
            initial="R"
            tone="purple"
          />
          <a
            v-radar="{
              name: 'customize-profile-link',
              label: '自定义账号、名字和头像',
              desc: 'Customize the new account profile'
            }"
            href="#"
            class="mt-2 inline-flex w-fit items-center gap-1 text-xs text-hint-2 no-underline hover:text-primary-600"
            @click.prevent="navigate('profile')"
            >自定义账号、名字和头像<UIIcon type="arrowDown" class="h-4 w-4"
          /></a>
        </div>
        <template #actions>
          <UIFullWidthButton primary @click="createAccount">创建新账号</UIFullWidthButton>
          <UIFullWidthButton @click="navigate('verify')">绑定到已有账号</UIFullWidthButton>
        </template>
      </PrototypeStep>

      <UIForm
        v-else-if="screen === 'profile'"
        :form="creationForm"
        class="flex min-h-0 flex-1 flex-col"
        @submit="createAccount"
      >
        <PrototypeStep>
          <h2 class="m-0 text-2xl font-semibold text-title">自定义新账号信息</h2>
          <div>
            <UIFormItem label="账号" path="username"
              ><UITextInput v-model:value="creationForm.value.username" color="white" size="large"
            /></UIFormItem>
            <UIFormItem label="名字" path="displayName" class="mt-3!"
              ><UITextInput v-model:value="creationForm.value.displayName" color="white" size="large"
            /></UIFormItem>
            <div class="mt-3">
              <div class="mb-2 text-hint-1">头像</div>
              <UIRadioGroup v-model:value="avatarChoice" class="flex flex-wrap gap-4">
                <UIRadio value="provider"
                  ><span class="inline-flex items-center gap-2"
                    ><span
                      class="flex h-10 w-10 items-center justify-center rounded-full bg-purple-300 text-base text-purple-700"
                      >R</span
                    >{{ providerDetails[pendingProvider].label }}头像</span
                  ></UIRadio
                >
                <UIRadio value="default"
                  ><span class="inline-flex items-center gap-2"
                    ><span
                      class="flex h-10 w-10 items-center justify-center rounded-full bg-turquoise-300 text-base text-turquoise-700"
                      >?</span
                    >默认头像</span
                  ></UIRadio
                >
              </UIRadioGroup>
            </div>
          </div>
          <template #actions><UIFullWidthButton primary html-type="submit">创建账号并继续</UIFullWidthButton></template>
        </PrototypeStep>
      </UIForm>

      <PrototypeStep v-else-if="screen === 'link'">
        <h2 class="m-0 text-2xl font-semibold text-title">要绑定此登录方式吗？</h2>
        <div class="flex flex-col gap-3">
          <PrototypeIdentity
            heading="待绑定身份"
            :platform="providerDetails[pendingProvider].label"
            name="Rowan"
            initial="R"
            tone="purple"
          />
          <PrototypeIdentity
            heading="要绑定的账号"
            :name="bindingAccount.name"
            :username="bindingAccount.username"
            :initial="bindingAccount.initial"
            :tone="bindingAccount.tone"
          />
        </div>
        <template #actions
          ><UIFullWidthButton primary @click="confirmLink">{{
            linkPurpose === 'add' ? '确认绑定' : '绑定并登录'
          }}</UIFullWidthButton></template
        >
      </PrototypeStep>

      <PrototypeStep v-else-if="screen === 'consent'">
        <h2 class="m-0 text-2xl font-semibold text-title">允许 {{ productName }} 访问你的账号吗？</h2>
        <PrototypeIdentity
          :name="account.name"
          :username="account.username"
          :initial="account.initial"
          :tone="account.tone"
        />
        <section class="rounded-md bg-grey-300 px-4 py-3">
          <h3 class="m-0 mb-2 text-base font-normal text-title">{{ productName }} 请求以下权限：</h3>
          <PrototypePermissions :permissions="permissions" />
        </section>
        <p class="m-0 text-sm text-hint-1">授权后，再次使用此账号登录 {{ productName }} 时无需重复确认。</p>
        <template #actions>
          <UIFullWidthButton primary @click="finishAuthorization(true)">允许访问</UIFullWidthButton>
          <UIFullWidthButton @click="finishAuthorization(false)">拒绝访问</UIFullWidthButton>
        </template>
      </PrototypeStep>
    </PrototypeLayout>
  </main>
  <PrototypeProviderModal
    :visible="providerDialogVisible"
    :provider="providerDialogProvider"
    :result="
      screen === 'removeVerify' || (screen === 'waiting' && verificationOrigin === 'removeVerify')
        ? account.id
        : authenticationResult
    "
    :accounts="Object.values(accounts)"
    @continue="continueProviderDialog"
    @cancel="cancelProviderDialog"
  />
</template>
