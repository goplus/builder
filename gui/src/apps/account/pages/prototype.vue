<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { UIButton, UIIcon } from '@/components/ui'
import { useI18n } from '@/utils/i18n'
import logoUrl from '@/components/account/sign-in/logo.svg'
import backgroundUrl from '@/components/account/sign-in/bg.svg'
import illustrationUrl from '@/components/account/sign-in/illustration.svg'
import PrototypeExperience from './prototype/PrototypeExperience.vue'
import PrototypeAssistant from './prototype/PrototypeAssistant.vue'
import PrototypeProviderModal from './prototype/PrototypeProviderModal.vue'
import {
  environments,
  providers,
  referenceGroups,
  referenceStates,
  scenes,
  type Environment,
  type ProviderName,
  type Purpose
} from './prototype/data'
import { usePrototype } from './prototype/use-prototype'

useI18n().setLang('zh')
const route = useRoute()
const router = useRouter()
const model = usePrototype()
const { state, scene, reference, isMini, isDesktop, account, provider, originName, helperName } = model
const sidebarOpen = ref(false)
const search = ref('')
const showStates = ref(false)
const filteredScenes = computed(() =>
  scenes.filter((item) =>
    `${item.id} ${item.title} ${item.description}`.toLowerCase().includes(search.value.toLowerCase())
  )
)
const activeGroup = computed(() => referenceGroups.find((item) => item.code === reference.value.group)!)
const isAssistant = computed(() => state.role === 'assistant')
const desktopFrame = computed(() => isDesktop.value && !isAssistant.value)
const hasAttempt = computed(() => ['launch', 'waiting', 'result'].includes(state.screen) || state.assistant != null)
const pageCaption = computed(() =>
  isAssistant.value ? `${helperName.value} · 协助入口` : `${model.environmentName.value} · 发起入口`
)

model.selectScene(typeof route.query.scene === 'string' ? route.query.scene : '07')
if (typeof route.query.state === 'string') model.selectReference(route.query.state, true)
if (route.query.assist === '1') {
  if (providers.some((item) => item.name === route.query.provider))
    state.provider = route.query.provider as ProviderName
  if (['login', 'verify', 'bind', 'unlink'].includes(String(route.query.purpose)))
    state.purpose = route.query.purpose as Purpose
  if (environments.some((item) => item.value === route.query.environment))
    state.environment = route.query.environment as Environment
  if (route.query.operation === 'bind' || route.query.operation === 'unlink') state.operation = route.query.operation
  if (route.query.oauth === '0') state.isOAuth = false
  state.generation = Number(route.query.attempt) || 0
  state.code = ['VFKQ WXRP', 'HKMT JNPS', 'BRYN KWXT'][state.generation % 3]
  state.assistant = 'pair'
  state.role = 'assistant'
  state.screen = 'waiting'
}

// This channel connects only local demo tabs; it never carries real accounts or credentials.
const channel = new BroadcastChannel('builder-account-facades-demo')
const demoId = typeof route.query.demo === 'string' ? route.query.demo : Date.now().toString(36)
watch(
  () => [state.attempt, state.providerResult] as const,
  ([attempt, result]) => {
    if (state.role === 'assistant') channel.postMessage({ demoId, generation: state.generation, attempt, result })
  }
)
channel.onmessage = ({ data }: MessageEvent<unknown>) => {
  if (data == null || typeof data !== 'object') return
  const message = data as Record<string, unknown>
  if (message.demoId !== demoId || message.generation !== state.generation || state.role === 'assistant') return
  if (
    ['pending', 'paired', 'processing', 'succeeded', 'cancelled', 'failed', 'expired'].includes(String(message.attempt))
  ) {
    state.attempt = message.attempt as typeof state.attempt
    if (['bound', 'unbound', 'other'].includes(String(message.result)))
      state.providerResult = message.result as typeof state.providerResult
  }
}
onBeforeUnmount(() => channel.close())

async function chooseScene(id: string) {
  model.selectScene(id)
  sidebarOpen.value = false
  await router.replace({ path: '/prototype', query: { scene: id } })
}
async function chooseReference(key: string) {
  model.selectReference(key, true)
  await router.replace({ path: '/prototype', query: { scene: state.scene, state: key } })
}
function changeEnvironment(event: Event) {
  model.chooseEnvironment((event.target as HTMLSelectElement).value as Environment)
}
function changeState(event: Event) {
  void chooseReference((event.target as HTMLSelectElement).value)
}
function changeGroup(event: Event) {
  const group = referenceGroups.find((item) => item.code === (event.target as HTMLSelectElement).value)
  if (group != null) void chooseReference(group.states[0].key)
}
const copyDemoLink = () => model.copyLink(demoId)
const experienceModel = { ...model, copyLink: copyDemoLink }
function closeSystemWindow() {
  state.outcome = 'cancelled'
  state.screen = 'destination'
}
function returnToOrigin() {
  state.role = 'origin'
  model.checkResult()
}
function changeSession(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  state.account = value === 'jia' || value === 'rowan' || value === 'alex' ? value : null
  state.chooseOtherAccount = false
}
function openSettings() {
  state.screen = 'settings'
  state.account = 'jia'
}
function openMethods() {
  state.environment = 'mobile'
  state.isOAuth = false
  state.screen = 'methods'
}
</script>

<template>
  <div class="prototype-workspace min-h-screen bg-grey-300 text-text">
    <header
      class="workspace-header flex min-h-18 flex-wrap items-center justify-between gap-3 border-b border-grey-400 bg-white px-4 py-3 tablet:px-6"
    >
      <div class="flex items-center gap-3">
        <img :src="logoUrl" alt="" class="h-9 w-9" />
        <div>
          <h1 class="m-0 text-base font-semibold text-title">
            XBuilder Account
            <span
              class="ml-1 rounded bg-turquoise-100 px-1.5 py-0.5 align-middle text-[10px] font-medium tracking-wide text-turquoise-700"
              >DEMO</span
            >
          </h1>
          <p class="m-0 mt-0.5 text-xs text-hint-1">跨平台账号交互</p>
        </div>
      </div>
      <div class="flex max-w-full min-w-0 items-center gap-2">
        <UIButton
          type="white"
          size="small"
          icon="list"
          class="shrink-0 whitespace-nowrap desktop:hidden!"
          @click="sidebarOpen = !sidebarOpen"
          >场景</UIButton
        ><label class="flex min-w-0 items-center gap-2 text-sm text-hint-1"
          ><span class="hidden tablet:inline">预览环境</span
          ><select
            v-radar="{ name: 'environment-select', label: '预览环境', desc: '' }"
            class="toolbar-select"
            :value="state.environment"
            @change="changeEnvironment"
          >
            <option v-for="environment in environments" :key="environment.value" :value="environment.value">
              {{ environment.label }}
            </option>
          </select></label
        ><UIButton
          v-radar="{ name: 'reset-demo', label: '重置当前场景', desc: '' }"
          type="white"
          size="small"
          icon="reload"
          @click="model.selectScene(state.scene)"
          ><span class="hidden tablet:inline">重置</span></UIButton
        >
      </div>
    </header>

    <div class="workspace-body flex">
      <button
        v-if="sidebarOpen"
        type="button"
        class="sidebar-backdrop fixed inset-0 z-20 border-0 bg-black/20 desktop:hidden"
        aria-label="关闭场景面板"
        @click="sidebarOpen = false"
      ></button>
      <aside
        class="prototype-sidebar shrink-0 border-r border-grey-400 bg-white"
        :class="sidebarOpen ? 'is-open' : null"
      >
        <div class="flex items-center justify-between px-5 pt-5 pb-4">
          <h2 class="m-0 text-sm font-semibold text-title">
            交互场景 <span class="ml-1 text-xs font-normal text-hint-1">{{ scenes.length }}</span>
          </h2>
          <UIButton
            type="white"
            size="small"
            icon="close"
            shape="square"
            class="desktop:hidden!"
            @click="sidebarOpen = false"
          />
        </div>
        <label class="mx-4 mb-4 flex items-center gap-2 rounded-md border border-grey-400 bg-grey-200 px-3"
          ><UIIcon type="search" class="h-4 w-4 shrink-0 text-hint-1" /><input
            v-model="search"
            v-radar="{ name: 'scene-search', label: '搜索演示场景', desc: '' }"
            class="h-9 w-full min-w-0 border-0 bg-transparent text-sm text-title outline-offset-2"
            type="search"
            placeholder="搜索场景"
        /></label>
        <nav class="scene-list flex flex-col gap-1 overflow-y-auto px-3 pb-4" aria-label="演示场景">
          <button
            v-for="item in filteredScenes"
            :key="item.id"
            v-radar="{ name: 'scene-button', label: `${item.id} ${item.title}`, desc: '', attrs: { name: item.id } }"
            type="button"
            class="scene-button flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-md border-0 px-3 py-2 text-left text-sm transition-colors"
            :class="
              state.scene === item.id
                ? 'bg-turquoise-100 text-turquoise-700'
                : 'bg-transparent text-grey-900 hover:bg-grey-300'
            "
            :aria-current="state.scene === item.id ? 'step' : false"
            @click="chooseScene(item.id)"
          >
            <span
              class="w-5 shrink-0 font-mono text-xs"
              :class="state.scene === item.id ? 'text-turquoise-700' : 'text-grey-700'"
              >{{ item.id }}</span
            ><span>{{ item.title }}</span
            ><UIIcon v-if="state.scene === item.id" type="arrowRightSmall" class="ml-auto h-4 w-4 shrink-0" />
          </button>
          <p v-if="filteredScenes.length === 0" class="px-3 text-sm text-hint-1">没有匹配的场景</p>
        </nav>
        <footer class="mt-auto border-t border-grey-400 p-4">
          <div class="flex gap-3 text-xs">
            <a
              href="https://github.com/goplus/builder/pull/3927/artifacts/3"
              target="_blank"
              rel="noopener noreferrer"
              class="text-grey-800 no-underline hover:text-turquoise-700"
              >交互原型 ↗</a
            ><a
              href="https://github.com/goplus/builder/pull/3942"
              target="_blank"
              rel="noopener noreferrer"
              class="text-grey-800 no-underline hover:text-turquoise-700"
              >组件样式 ↗</a
            >
          </div>
          <p class="m-0 mt-3 text-[11px]/5 text-hint-1">仅前端交互演示，账号与第三方结果均为模拟。</p>
        </footer>
      </aside>

      <main class="min-w-0 flex-1">
        <section class="mx-auto flex max-w-300 flex-col gap-3 px-4 pt-6 pb-4 tablet:px-8">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <span class="rounded border border-grey-500 bg-white px-2 py-1 font-mono text-xs text-hint-1">{{
                state.scene
              }}</span>
              <h2 class="m-0 text-lg font-semibold text-title">{{ scene.title }}</h2>
            </div>
            <button
              v-radar="{ name: 'state-explorer-toggle', label: '页面状态索引', desc: '按原型的 F 编号定位页面状态' }"
              type="button"
              class="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border border-grey-500 bg-white px-3 text-xs text-grey-800 hover:border-turquoise-400"
              :aria-expanded="showStates"
              @click="showStates = !showStates"
            >
              <UIIcon type="layer" class="h-3.5 w-3.5" />{{
                showStates ? '收起状态索引' : `${referenceStates.length} 个参考状态`
              }}<UIIcon type="arrowDown" class="h-3 w-3" :class="showStates ? 'rotate-180' : null" />
            </button>
          </div>
          <p class="m-0 max-w-200 text-sm/6 text-hint-1">{{ scene.description }}</p>
          <div
            v-if="showStates"
            class="flex flex-wrap items-center gap-3 rounded-lg border border-grey-400 bg-white p-3"
          >
            <label class="flex min-w-0 basis-full items-center gap-2 text-xs text-hint-1 tablet:flex-1 tablet:basis-0"
              >页面组<select class="toolbar-select min-w-0 flex-1" :value="reference.group" @change="changeGroup">
                <option v-for="group in referenceGroups" :key="group.code" :value="group.code">
                  {{ group.code }} {{ group.title }}
                </option>
              </select></label
            ><label class="flex min-w-0 basis-full items-center gap-2 text-xs text-hint-1 tablet:flex-1 tablet:basis-0"
              >状态<select class="toolbar-select min-w-0 flex-1" :value="reference.key" @change="changeState">
                <option v-for="item in activeGroup.states" :key="item.key" :value="item.key">
                  {{ item.key }} {{ item.label }}
                </option>
              </select></label
            >
          </div>
        </section>

        <section
          class="preview-stage mx-3 mb-6 flex flex-col items-center rounded-2xl border border-white bg-cover bg-center px-3 py-5 tablet:mx-6 tablet:px-6"
          :style="{ backgroundImage: `url(${backgroundUrl})` }"
        >
          <div class="mb-5 flex flex-wrap items-center justify-center gap-2">
            <div class="flex rounded-lg border border-white bg-white/60 p-1">
              <button
                v-radar="{ name: 'origin-tab', label: '发起入口', desc: '' }"
                type="button"
                class="role-button"
                :class="!isAssistant ? 'is-active' : null"
                :aria-pressed="!isAssistant"
                @click="state.role = 'origin'"
              >
                发起入口</button
              ><button
                v-radar="{ name: 'assistant-tab', label: '协助入口', desc: '' }"
                type="button"
                class="role-button"
                :class="isAssistant ? 'is-active' : null"
                :aria-pressed="isAssistant"
                @click="model.showAssistant"
              >
                协助入口<span
                  v-if="state.attempt === 'succeeded'"
                  class="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-turquoise-600"
                ></span>
              </button>
            </div>
            <span
              v-if="state.environment === 'half' && !isAssistant"
              class="rounded bg-white/70 px-2 py-1 text-xs text-hint-1"
              >向下滚动查看完整操作</span
            >
          </div>

          <div
            class="device-frame"
            :class="[
              desktopFrame ? 'desktop-frame' : 'phone-frame',
              state.environment === 'half' && !isAssistant ? 'half-frame' : null
            ]"
          >
            <div
              v-if="!desktopFrame"
              class="device-chrome flex shrink-0 items-center justify-between gap-2 border-b border-grey-400 bg-white px-5 py-3"
            >
              <span class="text-xs font-medium text-grey-900">{{
                isAssistant
                  ? state.provider === 'wechat'
                    ? 'XBuilder'
                    : 'account.xbuilder.com'
                  : state.environment === 'native'
                    ? 'account.xbuilder.com'
                    : isMini
                      ? 'XBuilder'
                      : 'account.xbuilder.com'
              }}</span>
              <div
                v-if="(isMini && !isAssistant) || (isAssistant && state.provider === 'wechat')"
                class="flex h-7 items-center gap-3 rounded-full border border-grey-500 px-3 text-grey-900"
                aria-hidden="true"
              >
                <span class="text-base leading-none">···</span
                ><span class="h-3 w-3 rounded-full border-2 border-grey-800"></span>
              </div>
              <UIButton
                v-else-if="state.environment === 'native' && !isAssistant"
                v-radar="{ name: 'close-system-window', label: '关闭系统认证窗口', desc: '关闭窗口与拒绝授权分开' }"
                type="white"
                size="small"
                @click="closeSystemWindow"
                >完成</UIButton
              ><UIIcon v-else type="statePrivate" class="h-4 w-4 text-grey-700" />
            </div>
            <div
              v-if="state.environment === 'half' && !isAssistant"
              class="host-preview flex min-h-30 shrink-0 flex-col justify-center px-6 py-5"
            >
              <span class="text-2xl font-semibold text-purple-700">XAtom</span
              ><span class="mt-2 text-xs text-grey-800">等待登录结果</span>
            </div>
            <div class="account-surface" :class="desktopFrame ? 'desktop-surface' : 'phone-surface'">
              <div
                v-if="desktopFrame"
                class="account-illustration relative hidden border-r border-grey-400 tablet:block"
                :style="{ backgroundImage: `url(${illustrationUrl})` }"
              >
                <h2 class="absolute top-7 left-9 m-0 text-[26px] font-normal text-title">
                  {{ state.screen === 'login' ? '登录' : 'XBuilder 账号' }}
                </h2>
              </div>
              <div class="account-scroll">
                <div class="account-content">
                  <p
                    v-if="!desktopFrame"
                    class="m-0 mb-7 flex items-center gap-2 text-xs font-medium tracking-wide text-grey-800"
                  >
                    <span class="inline-block h-1.5 w-1.5 rounded-full bg-turquoise-500"></span>XBuilder 账号
                  </p>
                  <PrototypeAssistant v-if="isAssistant" :model="model" /><PrototypeExperience
                    v-else
                    :model="experienceModel"
                  />
                </div>
              </div>
            </div>
          </div>

          <div class="mt-4 flex items-center gap-2 text-xs text-grey-800">
            <UIIcon :type="isAssistant ? 'exchange' : isMini ? 'gamepad' : 'statePrivate'" class="h-3.5 w-3.5" />{{
              pageCaption
            }}<span v-if="!isAssistant && state.account != null" class="text-grey-700">· @{{ account.username }}</span>
          </div>
          <section
            class="simulation-panel mt-5 flex w-full max-w-210 flex-col gap-3 rounded-xl border border-white bg-white/75 p-4"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-xs font-medium text-grey-800"
                ><UIIcon type="setting" class="h-4 w-4" />演示控制<span class="font-normal text-grey-700"
                  >· 不属于正式页面</span
                ></span
              ><span class="text-xs text-hint-1">{{ isAssistant ? `${provider.label} 验证` : model.title.value }}</span>
            </div>
            <div v-if="hasAttempt || isAssistant" class="flex flex-wrap items-center gap-2">
              <UIButton
                v-if="!isAssistant"
                v-radar="{ name: 'open-assistant-demo', label: '去协助入口验证', desc: '' }"
                type="secondary"
                size="small"
                @click="model.showAssistant"
                >去协助入口验证 <UIIcon type="arrowRightSmall" class="ml-1 h-3 w-3" /></UIButton
              ><UIButton v-else type="secondary" size="small" @click="returnToOrigin"
                >回到{{ originName }} <UIIcon type="arrowRightSmall" class="ml-1 h-3 w-3" /></UIButton
              ><UIButton
                v-if="isAssistant && state.unsupported"
                type="white"
                size="small"
                @click="state.unsupported = false"
                >模拟在系统浏览器打开</UIButton
              ><UIButton
                v-if="isAssistant && state.attempt === 'processing'"
                type="white"
                size="small"
                @click="model.resumeAssistant"
                >模拟第三方返回</UIButton
              ><UIButton type="white" size="small" @click="model.simulate('expired')">验证过期</UIButton
              ><UIButton type="white" size="small" @click="model.simulate('lost-code')">校验码丢失</UIButton
              ><UIButton type="white" size="small" @click="model.simulate('disabled')">提供方停用</UIButton>
            </div>
            <div v-else class="flex flex-wrap items-center gap-2">
              <label class="flex items-center gap-2 text-xs text-grey-800"
                >账号会话<select class="toolbar-select" :value="state.account ?? 'none'" @change="changeSession">
                  <option value="none">未登录</option>
                  <option value="jia">Jia Lin 已登录</option>
                  <option v-if="state.account === 'rowan'" value="rowan">{{ account.name }} 已登录</option>
                  <option v-if="state.account === 'alex'" value="alex">Alex Chen 已登录</option>
                </select></label
              ><label
                v-if="state.isOAuth"
                class="flex cursor-pointer items-center gap-2 px-2 py-1 text-xs text-grey-800"
                ><input
                  v-model="state.extraScope"
                  type="checkbox"
                  @change="state.existingGrant = false"
                />请求修改资料权限</label
              ><UIButton v-if="isMini" type="white" size="small" @click="openSettings">主小程序设置</UIButton>
            </div>
            <div class="flex flex-wrap gap-2">
              <UIButton
                v-if="state.isOAuth && isMini && !state.lostCaller"
                type="white"
                size="small"
                @click="model.simulate('lost-caller')"
                >模拟调用关系中断</UIButton
              ><UIButton
                v-if="state.lostCaller || state.screen === 'recover'"
                type="secondary"
                size="small"
                @click="model.restoreCaller"
                >{{ state.linkExpired ? '从 XAtom 重新发起登录' : '从 XAtom 恢复原请求' }}</UIButton
              ><UIButton
                v-if="state.environment === 'half'"
                type="white"
                size="small"
                @click="state.environment = 'mini'"
                >切换全屏</UIButton
              ><UIButton
                v-if="state.screen === 'destination' && state.account != null"
                type="white"
                size="small"
                @click="openMethods"
                >查看账号管理</UIButton
              >
            </div>
          </section>
        </section>
      </main>
    </div>
    <PrototypeProviderModal
      :visible="state.dialogVisible"
      :provider="state.provider"
      :result="state.providerResult"
      @continue="model.finishProvider"
      @cancel="model.cancelProvider()"
      @fail="model.cancelProvider(true)"
    />
  </div>
</template>

<style scoped>
.workspace-header {
  position: sticky;
  top: 0;
  z-index: 10;
}
.prototype-sidebar {
  position: sticky;
  top: 73px;
  display: flex;
  flex-direction: column;
  width: 264px;
  height: calc(100dvh - 73px);
}
.scene-list {
  flex: 1 1 0;
  min-height: 0;
  scrollbar-width: thin;
}
.preview-stage {
  background-color: #eff3fd;
}
.toolbar-select {
  min-width: 0;
  max-width: 100%;
  min-height: 32px;
  border: 1px solid var(--ui-color-grey-500);
  border-radius: 6px;
  background: var(--ui-color-grey-100);
  padding: 5px 28px 5px 9px;
  color: var(--ui-color-grey-900);
  font: inherit;
  font-size: 12px;
}
.role-button {
  min-height: 34px;
  min-width: 100px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  padding: 6px 16px;
  color: var(--ui-color-grey-800);
  font-size: 13px;
  cursor: pointer;
  transition:
    background-color 150ms,
    color 150ms,
    box-shadow 150ms;
}
.role-button.is-active {
  background: var(--ui-color-grey-100);
  color: var(--ui-color-turquoise-700);
  box-shadow: 0 1px 4px rgb(0 0 0 / 6%);
}
.device-frame {
  display: flex;
  min-width: 0;
  max-width: 100%;
  flex-direction: column;
  overflow: hidden;
  background: var(--ui-color-grey-100);
  box-shadow:
    0 16px 40px -16px rgb(64 186 196 / 20%),
    0 1px 3px rgb(0 0 0 / 3%);
}
.phone-frame {
  width: 390px;
  height: clamp(560px, calc(100dvh - 300px), 744px);
  border: 5px solid rgb(255 255 255 / 80%);
  border-radius: 24px;
}
.desktop-frame {
  width: 1000px;
  min-height: 600px;
  border-radius: 16px;
  background: rgb(255 255 255 / 85%);
}
.account-surface {
  min-height: 0;
  flex: 1 1 0;
}
.phone-surface {
  display: flex;
}
.account-scroll {
  min-width: 0;
  min-height: 0;
  flex: 1 1 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.account-content {
  width: 100%;
  padding: 24px 22px 28px;
}
.desktop-surface {
  display: grid;
  grid-template-columns: 1fr 1fr;
  min-height: 600px;
}
.account-illustration {
  background-position: center;
  background-repeat: no-repeat;
  background-size: min(100%, 472px);
}
.desktop-surface .account-scroll {
  display: flex;
  max-height: 700px;
}
.desktop-surface .account-content {
  width: 100%;
  max-width: 416px;
  margin: auto;
  padding: 48px 40px;
}
.half-frame {
  background: var(--ui-color-purple-100);
}
.half-frame .account-surface {
  overflow: hidden;
  border-top: 1px solid var(--ui-color-grey-400);
  border-radius: 20px 20px 0 0;
  background: var(--ui-color-grey-100);
}
.host-preview {
  background: linear-gradient(135deg, var(--ui-color-purple-100), var(--ui-color-blue-100));
}
@media (max-width: 1279px) {
  .prototype-sidebar {
    position: fixed;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 30;
    height: 100dvh;
    transform: translateX(-100%);
    visibility: hidden;
  }
  .prototype-sidebar.is-open {
    transform: translateX(0);
    visibility: visible;
  }
}
@media (max-width: 767px) {
  .workspace-header {
    min-height: 76px;
  }
  .desktop-surface {
    display: flex;
    min-height: 0;
  }
  .desktop-surface .account-content {
    padding: 28px 22px;
  }
  .desktop-surface .account-scroll {
    max-height: none;
  }
  .device-frame {
    min-width: 0;
    width: 100%;
  }
  .phone-frame {
    height: 680px;
    border-width: 3px;
    border-radius: 18px;
  }
  .simulation-panel {
    padding: 12px;
  }
  .role-button {
    min-width: 90px;
  }
  .toolbar-select {
    font-size: 14px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .role-button {
    transition: none;
  }
}
</style>
