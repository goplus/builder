<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { UIButton } from '@/components/ui'
import { useI18n } from '@/utils/i18n'
import logoUrl from '@/components/account/sign-in/logo.svg'
import backgroundUrl from '@/components/account/sign-in/bg.svg'
import PrototypeExperience from './prototype/PrototypeExperience.vue'
import PrototypeAssistant from './prototype/PrototypeAssistant.vue'
import PrototypeWaiting from './prototype/PrototypeWaiting.vue'
import PrototypeDevice from './prototype/PrototypeDevice.vue'
import PrototypeProviderModal from './prototype/PrototypeProviderModal.vue'
import PrototypeFlowchart from './prototype/PrototypeFlowchart.vue'
import PrototypeButton from './prototype/PrototypeButton.vue'
import PrototypeTextButton from './prototype/PrototypeTextButton.vue'
import { corePages, corePageSections, getCorePage, type CorePageCode } from './prototype/core-pages'
import {
  environments,
  providers,
  type AttemptStatus,
  type Environment,
  type ProviderName,
  type ProviderResult,
  type Purpose
} from './prototype/data'
import { usePrototype } from './prototype/use-prototype'

useI18n().setLang('zh')
const route = useRoute()
const router = useRouter()
const model = usePrototype()
const { state, isMini, helperName } = model
const sidebarOpen = ref(false)
const flowchartVisible = ref(false)
const assistantOpened = ref(false)
const originPanel = ref<HTMLElement | null>(null)
const assistantPanel = ref<HTMLElement | null>(null)
const entry = computed(() => getCorePage(route.query.page))
const standaloneAssistant = computed(() => route.query.assist === '1')
const demoOnly = computed(() => route.query.view === 'demo')
const callerVisible = ref(false)
const runId = ref('')
let runNumber = 0
let initializing = false
const channel = new BroadcastChannel('builder-account-facades-demo')
const sections = corePageSections.map((section) => ({
  title: section.title,
  pages: corePages.filter((item) => (section.codes as readonly string[]).includes(item.code))
}))
const hasAssistance = computed(() => state.assistant != null && !state.localAttempt)
const showCaller = computed(() => state.screen === 'recover')
const externalDestination = computed(
  () => state.screen === 'destination' && state.isOAuth && state.product !== 'XBuilder 产品模块'
)
const originContainer = computed(() => {
  if (externalDestination.value) return 'browser'
  if (state.environment === 'desktop') return 'desktop'
  if (state.environment === 'native') return 'native'
  if (state.environment === 'half') return 'half'
  return isMini.value ? 'mini' : 'browser'
})
const currentPage = computed(() => {
  let code: CorePageCode
  if (standaloneAssistant.value || (state.role === 'assistant' && hasAssistance.value)) {
    code = state.assistant === 'result' ? 'F07' : state.assistant === 'resume' ? 'F06' : 'F05'
  } else if (state.screen === 'launch') code = 'F03'
  else if (state.screen === 'waiting') code = 'F04'
  else if (state.screen === 'result') code = 'F08'
  else if (state.screen === 'recover') code = 'F09'
  else if (state.screen === 'terminal') code = 'F10'
  else if (state.screen === 'settings' || (entry.value.code === 'F12' && state.screen === 'destination')) code = 'F12'
  else if (entry.value.code === 'F11') code = 'F11'
  else if (entry.value.code === 'F13') code = 'F13'
  else code = state.screen === 'login' || (state.screen === 'password' && state.purpose === 'login') ? 'F01' : 'F02'
  return getCorePage(code)
})

watch(
  () => state.generation,
  () => {
    if (!initializing) assistantOpened.value = false
  },
  { flush: 'sync' }
)
function initialize() {
  initializing = true
  model.selectReference(entry.value.reference)
  if (entry.value.code === 'F12') state.product = 'XBuilder 产品模块'
  if (state.assistant != null) {
    if (state.attempt === 'paired') state.assistant = 'resume'
    if (state.attempt === 'succeeded') state.assistant = 'result'
    if (state.attempt === 'pending') state.screen = 'launch'
  }
  if (standaloneAssistant.value) {
    if (providers.some((item) => item.name === route.query.provider))
      state.provider = route.query.provider as ProviderName
    if (['login', 'verify', 'bind', 'unlink'].includes(String(route.query.purpose)))
      state.purpose = route.query.purpose as Purpose
    if (environments.some((item) => item.value === route.query.environment))
      state.environment = route.query.environment as Environment
    if (route.query.operation === 'bind' || route.query.operation === 'unlink') state.operation = route.query.operation
    state.isOAuth = route.query.oauth !== '0'
    const generation = Number(route.query.attempt)
    state.generation = Number.isSafeInteger(generation) && generation >= 0 ? generation : 0
    state.code = ['VFKQ WXRP', 'HKMT JNPS', 'BRYN KWXT'][state.generation % 3]
    state.attempt = 'pending'
    state.assistant = 'pair'
    state.role = 'assistant'
    state.screen = 'launch'
  }
  assistantOpened.value = state.role === 'assistant' || state.attempt !== 'pending'
  sidebarOpen.value = false
  callerVisible.value = false
  runNumber += 1
  runId.value =
    standaloneAssistant.value && typeof route.query.demo === 'string'
      ? route.query.demo
      : `${Date.now().toString(36)}-${runNumber}`
  initializing = false
}
watch(
  () => {
    const query = { ...route.query }
    delete query.view
    return JSON.stringify(query)
  },
  initialize,
  { immediate: true }
)
watch(showCaller, (visible) => {
  if (!visible) callerVisible.value = false
})
watch(
  () => state.attempt,
  (attempt) => {
    if (hasAssistance.value && state.screen === 'launch' && ['paired', 'processing', 'succeeded'].includes(attempt))
      state.screen = 'waiting'
  }
)

// Only local fixture progress is exchanged; real account data and credentials never enter this demo channel.
watch(
  () => [state.attempt, state.providerResult] as const,
  ([attempt, result]) => {
    if (state.role === 'assistant')
      channel.postMessage({ type: 'attempt-status', runId: runId.value, generation: state.generation, attempt, result })
  }
)
channel.onmessage = ({ data }: MessageEvent<unknown>) => {
  if (data == null || typeof data !== 'object' || standaloneAssistant.value) return
  const message = data as Record<string, unknown>
  if (
    message.type !== 'attempt-status' ||
    message.runId !== runId.value ||
    message.generation !== state.generation ||
    !hasAssistance.value
  )
    return
  if (['succeeded', 'failed', 'cancelled', 'expired'].includes(state.attempt)) return
  if (
    !['pending', 'paired', 'processing', 'succeeded', 'cancelled', 'failed', 'expired'].includes(
      String(message.attempt)
    )
  )
    return
  if (message.attempt === 'pending' && state.attempt !== 'pending') return
  state.attempt = message.attempt as AttemptStatus
  if (['bound', 'unbound', 'other'].includes(String(message.result)))
    state.providerResult = message.result as ProviderResult
  state.assistant = state.attempt === 'pending' ? 'pair' : state.attempt === 'paired' ? 'resume' : 'result'
  assistantOpened.value = true
}
onBeforeUnmount(() => channel.close())

function focusOrigin() {
  callerVisible.value = false
  state.role = 'origin'
}
function enterCorePage(code: CorePageCode) {
  sidebarOpen.value = false
  if (code === entry.value.code && !standaloneAssistant.value) initialize()
}
function focusAssistant() {
  callerVisible.value = false
  state.role = 'assistant'
}
function setDemoOnly(enabled: boolean) {
  sidebarOpen.value = false
  const query = { ...route.query }
  if (enabled) query.view = 'demo'
  else delete query.view
  router.replace({ query })
}
async function openAssistance() {
  model.showAssistant()
  assistantOpened.value = true
  // Wait for the assistance form to replace the unopened-link placeholder.
  await nextTick()
  assistantPanel.value?.scrollIntoView({ block: 'nearest' })
  assistantPanel.value?.querySelector<HTMLInputElement>('input')?.focus()
}
async function returnToOrigin() {
  focusOrigin()
  model.checkResult()
  // Wait for the origin panel to show the checked result before returning focus.
  await nextTick()
  originPanel.value?.scrollIntoView({ block: 'nearest' })
}
const originModel = {
  ...model,
  copyLink: () => model.copyLink(runId.value),
  showAssistant: openAssistance,
  selectScene: () => initialize()
}
function closeSystemWindow() {
  state.outcome = 'cancelled'
  state.screen = 'destination'
  state.assistant = null
}
function restartAuthorization() {
  focusOrigin()
  state.lostCaller = false
  state.linkExpired = false
  state.operation = 'login'
  state.isOAuth = true
  state.chooseOtherAccount = false
  state.assistant = null
  state.screen = 'login'
  state.history = []
}
function restoreCaller() {
  focusOrigin()
  model.restoreCaller()
}
function openAccountPage() {
  state.role = 'origin'
  state.environment = 'desktop'
  state.isOAuth = false
  state.operation = 'login'
  state.assistant = null
  state.screen = 'methods'
  state.history = []
}
function cancelAtCaller() {
  focusOrigin()
  model.cancel()
}
function setLayout(environment: Environment) {
  state.environment = environment
  state.role = 'origin'
}
</script>

<template>
  <div class="demo-workspace min-h-screen bg-grey-300 text-text" :class="{ 'demo-only': demoOnly }">
    <header
      v-if="!demoOnly"
      class="demo-header flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-grey-400 bg-white px-4 py-2 tablet:px-5"
    >
      <div class="flex min-w-0 items-center gap-2 tablet:gap-3">
        <img :src="logoUrl" alt="" class="h-8 w-8 shrink-0 tablet:h-9 tablet:w-9" />
        <div
          class="min-w-0"
          :class="state.account != null && !isMini && !standaloneAssistant ? 'hidden tablet:block' : null"
        >
          <h1 class="m-0 truncate text-base font-semibold text-title">
            <span class="tablet:hidden">Account</span><span class="hidden tablet:inline">XBuilder Account</span>
          </h1>
          <p class="m-0 mt-0.5 hidden text-xs text-hint-1 tablet:block">交互 Demo</p>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <UIButton
          v-radar="{ name: 'flow-navigation-toggle', label: '流程入口', desc: '' }"
          type="white"
          size="small"
          icon="list"
          class="whitespace-nowrap tablet:hidden!"
          :aria-expanded="sidebarOpen"
          @click="sidebarOpen = !sidebarOpen"
          >入口</UIButton
        ><UIButton
          v-if="state.account != null && !isMini && !standaloneAssistant"
          v-radar="{ name: 'account-page-button', label: '账号页', desc: '管理模拟账号的绑定方式' }"
          type="white"
          size="small"
          @click="openAccountPage"
          >账号页</UIButton
        ><UIButton
          v-radar="{ name: 'flowchart-button', label: '查看交互流程图', desc: '查看核心页面之间的交互关系' }"
          type="white"
          size="small"
          icon="list"
          @click="flowchartVisible = true"
          >流程图</UIButton
        ><UIButton
          v-radar="{ name: 'demo-only-button', label: '手机预览Demo', desc: '隐藏页面说明，按屏幕尺寸体验交互 Demo' }"
          type="white"
          size="small"
          @click="setDemoOnly(true)"
          >手机预览Demo</UIButton
        ><UIButton
          v-radar="{ name: 'restart-demo', label: '重新开始', desc: '重新开始当前核心流程' }"
          type="primary"
          size="small"
          icon="reload"
          @click="initialize"
          >重新开始</UIButton
        >
      </div>
    </header>
    <div
      v-else
      class="demo-toolbar flex shrink-0 items-center justify-between gap-2 border-b border-grey-400 bg-white px-3 py-2"
    >
      <UIButton
        v-radar="{ name: 'exit-demo-only-button', label: '返回展示', desc: '返回核心页面及说明' }"
        type="white"
        size="small"
        @click="setDemoOnly(false)"
        >返回展示</UIButton
      >
      <div v-if="!standaloneAssistant && (hasAssistance || showCaller)" class="flex gap-1">
        <UIButton
          v-radar="{ name: 'demo-origin-button', label: '发起入口', desc: '' }"
          :type="state.role === 'origin' && !callerVisible ? 'primary' : 'white'"
          size="small"
          @click="focusOrigin"
          >发起入口</UIButton
        ><UIButton
          v-if="hasAssistance"
          v-radar="{ name: 'demo-assistant-button', label: '协助入口', desc: '' }"
          :type="state.role === 'assistant' ? 'primary' : 'white'"
          size="small"
          @click="focusAssistant"
          >协助入口</UIButton
        ><UIButton
          v-if="showCaller"
          v-radar="{ name: 'demo-caller-button', label: '原应用', desc: '' }"
          :type="callerVisible ? 'primary' : 'white'"
          size="small"
          @click="callerVisible = true"
          >原应用</UIButton
        >
      </div>
      <UIButton
        v-radar="{ name: 'restart-demo-only', label: '重新开始', desc: '重新开始当前核心流程' }"
        type="white"
        size="small"
        shape="square"
        icon="reload"
        @click="initialize"
      />
    </div>
    <div class="demo-body flex">
      <button
        v-if="sidebarOpen && !demoOnly"
        v-radar="{ name: 'close-flow-navigation', label: '关闭流程入口', desc: '' }"
        type="button"
        class="fixed inset-0 z-20 border-0 bg-black/20 tablet:hidden"
        @click="sidebarOpen = false"
      ></button>
      <aside
        v-if="!demoOnly"
        class="demo-sidebar shrink-0 border-r border-grey-400 bg-white"
        :class="sidebarOpen ? 'is-open' : null"
      >
        <nav class="flex min-h-0 flex-col gap-6 overflow-y-auto px-3 py-5" aria-label="核心流程入口">
          <section v-for="section in sections" :key="section.title">
            <h2 class="m-0 mb-2 px-3 text-xs font-medium text-grey-800">{{ section.title }}</h2>
            <div class="flex flex-col gap-1">
              <RouterLink
                v-for="item in section.pages"
                :key="item.code"
                v-radar="{
                  name: 'core-flow-link',
                  label: `${item.code} ${item.title}`,
                  desc: '从此核心流程开始体验',
                  attrs: { name: item.code }
                }"
                :to="{ path: '/prototype', query: { page: item.code } }"
                class="flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm no-underline transition-colors"
                :class="
                  item.code === currentPage.code
                    ? 'bg-turquoise-200 font-semibold text-turquoise-700'
                    : 'text-grey-900 hover:bg-grey-300'
                "
                :aria-current="item.code === currentPage.code ? 'step' : false"
                @click="enterCorePage(item.code)"
                ><span class="shrink-0 font-mono text-xs">{{ item.code }}</span
                ><span>{{ item.title }}</span></RouterLink
              >
            </div>
          </section>
        </nav>
      </aside>
      <main class="demo-main min-w-0 flex-1">
        <header
          v-if="!demoOnly"
          class="context-header flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 tablet:px-5"
        >
          <span class="shrink-0 rounded border border-grey-500 bg-white px-2 py-1 font-mono text-xs text-hint-1">{{
            currentPage.code
          }}</span>
          <h2 class="m-0 shrink-0 text-base font-semibold text-title">{{ currentPage.title }}</h2>
          <p class="m-0 min-w-0 flex-1 text-xs/5 text-hint-1">{{ currentPage.description }}</p>
          <div v-if="entry.code === 'F11'" class="flex gap-1">
            <UIButton
              v-radar="{ name: 'half-layout-button', label: '半屏', desc: '' }"
              type="white"
              size="small"
              :aria-pressed="state.environment === 'half'"
              @click="setLayout('half')"
              >半屏</UIButton
            ><UIButton
              v-radar="{ name: 'full-layout-button', label: '全屏', desc: '' }"
              type="white"
              size="small"
              :aria-pressed="state.environment === 'mini'"
              @click="setLayout('mini')"
              >全屏</UIButton
            >
          </div>
          <div v-if="entry.code === 'F13' && !hasAssistance" class="flex gap-1">
            <UIButton
              v-radar="{ name: 'web-layout-button', label: '网页', desc: '' }"
              type="white"
              size="small"
              :aria-pressed="state.environment === 'desktop'"
              @click="setLayout('desktop')"
              >网页</UIButton
            ><UIButton
              v-radar="{ name: 'native-layout-button', label: '系统窗口', desc: '' }"
              type="white"
              size="small"
              :aria-pressed="state.environment === 'native'"
              @click="setLayout('native')"
              >系统窗口</UIButton
            >
          </div>
        </header>
        <section
          class="demo-stage mx-3 mb-4 rounded-2xl border border-white bg-cover bg-center p-3 tablet:mx-5 tablet:p-4"
          :style="demoOnly ? null : { backgroundImage: `url(${backgroundUrl})` }"
          aria-label="可交互的账号 Demo"
        >
          <div
            class="device-grid"
            :class="{
              paired: !standaloneAssistant && (hasAssistance || showCaller),
              'desktop-grid': originContainer === 'desktop' && !standaloneAssistant
            }"
          >
            <section
              v-if="!standaloneAssistant"
              v-show="!demoOnly || (state.role === 'origin' && !callerVisible)"
              ref="originPanel"
              class="demo-panel"
              :aria-label="externalDestination ? '外部应用页面（模拟）' : '发起入口'"
              @pointerdown.capture="focusOrigin"
              @focusin.capture="focusOrigin"
            >
              <header v-if="!demoOnly" class="mb-2 flex min-h-7 items-center justify-between gap-2 px-1">
                <strong class="text-xs font-medium text-grey-900">{{
                  externalDestination ? state.product : isMini ? 'XBuilder 主小程序' : 'Account Web'
                }}</strong
                ><span class="text-[11px] text-grey-800">{{
                  externalDestination ? '外部页面 · 模拟' : '发起入口'
                }}</span>
              </header>
              <PrototypeDevice
                :container="originContainer"
                :full-size="demoOnly"
                :login-background="state.screen === 'login'"
                :chrome-label="externalDestination ? `${state.product} · 外部页面（模拟）` : undefined"
                :title="state.screen === 'login' ? '登录' : 'XBuilder 账号'"
                @close="closeSystemWindow"
                ><PrototypeWaiting
                  v-if="state.screen === 'waiting' && hasAssistance"
                  :model="originModel" /><PrototypeExperience
                  v-else
                  :model="originModel"
                  :external-destination="externalDestination"
              /></PrototypeDevice>
            </section>
            <section
              v-if="hasAssistance || standaloneAssistant"
              v-show="!demoOnly || (state.role === 'assistant' && !callerVisible) || standaloneAssistant"
              ref="assistantPanel"
              class="demo-panel"
              aria-label="协助入口"
              @pointerdown.capture="focusAssistant"
              @focusin.capture="focusAssistant"
            >
              <header
                class="mb-2 flex min-h-7 items-center justify-between gap-2 px-1"
                :class="demoOnly ? 'px-3 pt-2' : null"
              >
                <strong class="text-xs font-medium text-grey-900">{{ helperName }}</strong
                ><UIButton
                  v-if="state.assistant === 'result' && !standaloneAssistant"
                  v-radar="{ name: 'return-origin-button', label: '回到发起入口', desc: '检查本次验证结果' }"
                  type="secondary"
                  size="small"
                  @click="returnToOrigin"
                  >回到发起入口</UIButton
                ><span v-else class="text-[11px] text-grey-800">协助入口</span>
              </header>
              <PrototypeDevice :container="state.provider === 'wechat' ? 'mini' : 'browser'" :full-size="demoOnly"
                ><PrototypeAssistant v-if="assistantOpened || standaloneAssistant" :model="model" />
                <div v-else class="flex min-h-100 flex-col items-center justify-center gap-5 text-center">
                  <div>
                    <h2 class="m-0 text-lg font-semibold text-title">{{ helperName }}</h2>
                    <p class="m-0 mt-2 text-sm/6 text-hint-1">尚未打开认证链接</p>
                  </div>
                  <PrototypeButton
                    v-radar="{
                      name: 'open-copied-link',
                      label: '打开已复制的链接',
                      desc: '在此体验协助入口的验证流程'
                    }"
                    primary
                    :disabled="!state.copied && !state.copyFailed"
                    @click="openAssistance"
                    >{{ state.copyFailed ? '在此打开协助入口' : '打开已复制的链接' }}</PrototypeButton
                  >
                </div></PrototypeDevice
              >
            </section>
            <section
              v-if="showCaller && !standaloneAssistant"
              v-show="!demoOnly || callerVisible"
              class="demo-panel"
              aria-label="原应用"
            >
              <header v-if="!demoOnly" class="mb-2 flex min-h-7 items-center justify-between px-1">
                <strong class="text-xs font-medium text-grey-900">{{ state.product }}</strong
                ><span class="text-[11px] text-grey-800">原应用 · Demo</span>
              </header>
              <PrototypeDevice container="browser" :full-size="demoOnly"
                ><div class="flex flex-col gap-3">
                  <div class="mb-5 flex flex-col items-center pt-16 text-center">
                    <img :src="logoUrl" alt="XBuilder" class="mb-3 h-16 w-16" />
                    <h2 class="m-0 text-2xl font-semibold text-title">继续登录 {{ state.product }}</h2>
                    <p class="m-0 mt-2 text-sm/6 text-hint-1">
                      {{
                        state.linkExpired
                          ? '原请求已无法恢复，请重新发起登录。'
                          : '原应用正在等待登录结果，可以继续原请求。'
                      }}
                    </p>
                  </div>
                  <PrototypeButton
                    v-if="!state.linkExpired"
                    v-radar="{ name: 'restore-caller-button', label: '继续原请求', desc: '' }"
                    primary
                    @click="restoreCaller"
                    >继续原请求</PrototypeButton
                  ><PrototypeButton
                    v-radar="{ name: 'restart-authorization-button', label: '重新发起登录', desc: '' }"
                    @click="restartAuthorization"
                    >重新发起登录</PrototypeButton
                  ><PrototypeTextButton
                    v-radar="{ name: 'cancel-caller-button', label: '取消登录', desc: '' }"
                    class="self-center"
                    @click="cancelAtCaller"
                    >取消登录</PrototypeTextButton
                  >
                </div></PrototypeDevice
              >
            </section>
          </div>
          <p v-if="!demoOnly" class="m-0 mt-3 text-center text-[11px]/5 text-grey-800">
            本地交互 Demo · 账号和第三方结果均为模拟
          </p>
        </section>
      </main>
    </div>
    <PrototypeProviderModal
      :visible="state.dialogVisible"
      :provider="state.provider"
      :result="state.providerResult"
      :purpose="state.purpose"
      @continue="model.finishProvider"
      @cancel="model.cancelProvider()"
      @fail="model.cancelProvider(true)"
    />
    <PrototypeFlowchart :visible="flowchartVisible" @close="flowchartVisible = false" />
  </div>
</template>

<style scoped>
.demo-header {
  position: sticky;
  top: 0;
  z-index: 10;
}
.demo-sidebar {
  position: sticky;
  top: 65px;
  display: flex;
  flex-direction: column;
  width: 232px;
  height: calc(100dvh - 65px);
}
.context-header {
  min-height: 58px;
}
.demo-stage {
  background-color: #eff3fd;
  container-type: inline-size;
}
.device-grid {
  display: grid;
  grid-template-columns: minmax(0, 390px);
  justify-content: center;
  gap: 20px;
}
.desktop-grid {
  grid-template-columns: minmax(0, 1000px);
}
.demo-panel {
  min-width: 0;
  scroll-margin-top: 80px;
}
.demo-only {
  display: flex;
  height: 100dvh;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
  background: var(--ui-color-grey-100);
}
.demo-only .demo-toolbar {
  padding-top: max(8px, env(safe-area-inset-top));
}
.demo-only .demo-body,
.demo-only .demo-main {
  display: flex;
  min-height: 0;
  flex: 1 1 0;
  flex-direction: column;
}
.demo-only .demo-stage {
  min-height: 0;
  flex: 1 1 0;
  margin: 0;
  border: 0;
  border-radius: 0;
  padding: 0;
  background: var(--ui-color-grey-100);
}
.demo-only .device-grid {
  display: block;
  width: 100%;
  max-width: 390px;
  height: 100%;
  margin-inline: auto;
}
.demo-only .desktop-grid {
  max-width: none;
}
.demo-only .demo-panel {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
}
@container (min-width: 620px) {
  .device-grid.paired {
    grid-template-columns: repeat(2, minmax(0, 390px));
  }
}
@media (max-width: 767px) {
  .demo-sidebar {
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 30;
    height: 100dvh;
    transform: translateX(-100%);
    visibility: hidden;
  }
  .demo-sidebar.is-open {
    transform: translateX(0);
    visibility: visible;
  }
  .context-header {
    padding-block: 10px;
  }
  .context-header p {
    flex-basis: 100%;
  }
}
</style>
