<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { UIButton, UIIcon } from '@/components/ui'
import { useI18n } from '@/utils/i18n'
import logoUrl from '@/components/account/sign-in/logo.svg'
import backgroundUrl from '@/components/account/sign-in/bg.svg'
import illustrationUrl from '@/components/account/sign-in/illustration.svg'
import PrototypeExperience from './prototype/PrototypeExperience.vue'
import PrototypeAssistant from './prototype/PrototypeAssistant.vue'
import PrototypeWaiting from './prototype/PrototypeWaiting.vue'
import { corePages, corePageSections, getCorePage } from './prototype/core-pages'
import { usePrototype } from './prototype/use-prototype'

useI18n().setLang('zh')
const route = useRoute()
const model = usePrototype()
const { state } = model
const sidebarOpen = ref(false)
const page = computed(() => getCorePage(route.query.page))
const sections = corePageSections.map((section) => ({
  title: section.title,
  pages: corePages.filter((item) => (section.codes as readonly string[]).includes(item.code))
}))

watch(
  page,
  (selected) => {
    model.selectReference(selected.reference)
    sidebarOpen.value = false
    if (selected.code === 'F02') state.extraScope = false
    if (selected.code === 'F04') state.notice = ''
  },
  { immediate: true }
)
</script>

<template>
  <div class="core-pages-workspace min-h-screen bg-grey-300 text-text">
    <header
      class="core-header flex min-h-18 items-center justify-between gap-3 border-b border-grey-400 bg-white px-4 py-3 tablet:px-6"
    >
      <div class="flex min-w-0 items-center gap-3">
        <img :src="logoUrl" alt="" class="h-9 w-9 shrink-0" />
        <div>
          <h1 class="m-0 text-base font-semibold text-title">XBuilder Account</h1>
          <p class="m-0 mt-0.5 text-xs text-hint-1">核心页面</p>
        </div>
      </div>
      <UIButton
        v-radar="{ name: 'page-navigation-toggle', label: '页面导航', desc: '' }"
        type="white"
        size="small"
        icon="list"
        class="shrink-0 whitespace-nowrap tablet:hidden!"
        :aria-expanded="sidebarOpen"
        @click="sidebarOpen = !sidebarOpen"
        >页面导航</UIButton
      >
      <span class="hidden text-xs text-hint-1 tablet:block">F01–F13</span>
    </header>

    <div class="flex">
      <button
        v-if="sidebarOpen"
        v-radar="{ name: 'close-page-navigation', label: '关闭页面导航', desc: '' }"
        type="button"
        class="fixed inset-0 z-20 border-0 bg-black/20 tablet:hidden"
        @click="sidebarOpen = false"
      ></button>
      <aside class="core-sidebar shrink-0 border-r border-grey-400 bg-white" :class="sidebarOpen ? 'is-open' : null">
        <div class="flex items-center justify-between px-5 pt-5 tablet:hidden">
          <span class="text-sm font-medium text-title">核心页面</span
          ><UIButton
            v-radar="{ name: 'close-page-navigation', label: '关闭页面导航', desc: '' }"
            type="white"
            size="small"
            icon="close"
            shape="square"
            @click="sidebarOpen = false"
          />
        </div>
        <nav class="core-navigation flex flex-col gap-7 overflow-y-auto px-3 py-6" aria-label="核心页面导航">
          <section v-for="section in sections" :key="section.title">
            <h2 class="m-0 mb-2 px-3 text-xs font-medium text-grey-800">{{ section.title }}</h2>
            <div class="flex flex-col gap-1">
              <RouterLink
                v-for="item in section.pages"
                :key="item.code"
                v-radar="{
                  name: 'core-page-link',
                  label: `${item.code} ${item.title}`,
                  desc: '',
                  attrs: { name: item.code }
                }"
                :to="{ path: '/prototype', query: { page: item.code } }"
                class="core-page-link flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm no-underline transition-colors"
                :class="
                  item.code === page.code
                    ? 'bg-turquoise-200 font-semibold text-turquoise-700'
                    : 'text-grey-900 hover:bg-grey-300'
                "
                :aria-current="item.code === page.code ? 'page' : false"
                @click="sidebarOpen = false"
                ><span
                  class="shrink-0 font-mono text-xs"
                  :class="item.code === page.code ? 'text-turquoise-700' : 'text-grey-800'"
                  >{{ item.code }}</span
                ><span>{{ item.title }}</span></RouterLink
              >
            </div>
          </section>
        </nav>
      </aside>

      <main class="min-w-0 flex-1">
        <header class="mx-auto flex max-w-300 flex-col gap-2 px-4 pt-6 pb-5 tablet:px-8">
          <p class="m-0 font-mono text-xs text-hint-1">{{ page.code }}</p>
          <h2 class="m-0 text-xl font-semibold text-title">{{ page.title }}</h2>
          <p class="m-0 max-w-200 text-sm/6 text-hint-1">{{ page.description }}</p>
        </header>
        <section
          class="core-preview-stage mx-3 mb-6 flex flex-col items-center rounded-2xl border border-white bg-cover bg-center px-3 py-7 tablet:mx-6 tablet:px-6"
          :style="{ backgroundImage: `url(${backgroundUrl})` }"
          aria-label="核心页面预览"
        >
          <div
            class="core-device"
            :class="[
              page.container === 'desktop' ? 'desktop-device' : 'phone-device',
              page.container === 'half' ? 'half-device' : null
            ]"
          >
            <div
              v-if="page.container !== 'desktop'"
              class="device-chrome flex min-h-13 shrink-0 items-center justify-between border-b border-grey-400 bg-white px-5 py-3"
            >
              <span class="text-xs font-medium text-grey-900">{{
                page.container === 'browser' ? 'account.xbuilder.com' : 'XBuilder'
              }}</span>
              <div
                v-if="page.container !== 'browser'"
                class="flex h-7 items-center gap-3 rounded-full border border-grey-500 px-3 text-grey-900"
                aria-hidden="true"
              >
                <span class="text-base leading-none">···</span
                ><span class="h-3 w-3 rounded-full border-2 border-grey-800"></span>
              </div>
              <UIIcon v-else type="statePrivate" class="h-4 w-4 text-grey-700" />
            </div>
            <div
              v-if="page.container === 'half'"
              class="host-preview flex min-h-30 shrink-0 flex-col justify-center px-6 py-5"
            >
              <span class="text-2xl font-semibold text-purple-700">XAtom</span
              ><span class="mt-2 text-xs text-grey-800">等待登录结果</span>
            </div>
            <div class="account-surface" :class="page.container === 'desktop' ? 'desktop-surface' : 'phone-surface'">
              <div
                v-if="page.container === 'desktop'"
                class="account-illustration relative hidden border-r border-grey-400 tablet:block"
                :style="{ backgroundImage: `url(${illustrationUrl})` }"
              >
                <h2 class="absolute top-7 left-9 m-0 text-[26px] font-normal text-title">登录</h2>
              </div>
              <div class="account-scroll">
                <div class="account-content">
                  <p
                    v-if="page.container !== 'desktop'"
                    class="m-0 mb-7 flex items-center gap-2 text-xs font-medium text-grey-800"
                  >
                    <span class="inline-block h-1.5 w-1.5 rounded-full bg-turquoise-500"></span>XBuilder 账号
                  </p>
                  <div inert>
                    <PrototypeWaiting v-if="page.code === 'F04'" />
                    <PrototypeAssistant v-else-if="state.role === 'assistant'" :model="model" /><PrototypeExperience
                      v-else
                      :model="model"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
          <p class="m-0 mt-5 text-center text-xs/5 text-grey-800">核心页面预览 · 流程演示后续补充</p>
        </section>
      </main>
    </div>
  </div>
</template>

<style scoped>
.core-header {
  position: sticky;
  top: 0;
  z-index: 10;
}
.core-sidebar {
  position: sticky;
  top: 73px;
  display: flex;
  flex-direction: column;
  width: 264px;
  height: calc(100dvh - 73px);
}
.core-navigation {
  min-height: 0;
  scrollbar-width: thin;
}
.core-page-link:focus-visible {
  outline: 2px solid var(--ui-color-turquoise-600);
  outline-offset: 2px;
}
.core-preview-stage {
  background-color: #eff3fd;
}
.core-device {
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
.phone-device {
  width: 390px;
  height: 740px;
  border: 5px solid rgb(255 255 255 / 80%);
  border-radius: 24px;
}
.desktop-device {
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
.half-device {
  background: var(--ui-color-purple-100);
}
.half-device .account-surface {
  overflow: hidden;
  border-top: 1px solid var(--ui-color-grey-400);
  border-radius: 20px 20px 0 0;
  background: var(--ui-color-grey-100);
}
.host-preview {
  background: linear-gradient(135deg, var(--ui-color-purple-100), var(--ui-color-blue-100));
}
@media (max-width: 767px) {
  .core-sidebar {
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 30;
    height: 100dvh;
    transform: translateX(-100%);
    visibility: hidden;
  }
  .core-sidebar.is-open {
    transform: translateX(0);
    visibility: visible;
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
  .core-device {
    width: 100%;
  }
  .phone-device {
    height: 700px;
    border-width: 3px;
    border-radius: 18px;
  }
}
</style>
