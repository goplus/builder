<template>
  <nav v-radar="{ name: 'navbar', desc: 'Top navigation bar' }" class="w-full flex justify-center text-grey-1000">
    <div
      class="h-12 w-full flex items-stretch justify-between gap-3"
      :class="{
        'max-w-310 desktop-large:max-w-373': centered,
        'max-tablet:h-auto max-tablet:flex-wrap max-tablet:gap-0 max-tablet:[&>div]:h-12 max-tablet:[&>div]:basis-auto':
          standaloneEditor
      }"
    >
      <div class="basis-[30%] flex">
        <NavbarLogo :class="{ 'ml-4': standaloneEditor }" />
        <slot name="left"></slot>
      </div>
      <div class="basis-[40%] flex items-center justify-center overflow-hidden">
        <slot name="center"></slot>
      </div>
      <div
        class="basis-[30%] flex items-center justify-end"
        :class="{
          'pr-1 max-tablet:ml-auto': standaloneEditor,
          'mr-2': !centered && !standaloneEditor
        }"
      >
        <slot name="right"></slot>
        <span
          v-if="standaloneEditor && signedIn.isSignedIn && $slots.right"
          aria-hidden="true"
          class="mx-2 h-6 w-px shrink-0 self-center bg-grey-1000/12"
        ></span>
        <NavbarNotifications
          v-if="signedIn.isSignedIn"
          :key="signedIn.username ?? undefined"
          :compact="standaloneEditor"
        />
        <NavbarProfile />
      </div>
    </div>
  </nav>
</template>

<script setup lang="ts">
import { useSignedIn } from '@/stores/user'
import NavbarLogo from './NavbarLogo.vue'
import NavbarNotifications from './NavbarNotifications.vue'
import NavbarProfile from './NavbarProfile.vue'

withDefaults(
  defineProps<{
    /**
     * Whether the navbar content should be centered (to keep consistent with the page content). Typically,
     * - We stretch the navbar content to full width for editor pages
     * - We center the navbar content for community pages
     */
    centered?: boolean
    /** Use the full-width standalone editor layout. */
    standaloneEditor?: boolean
  }>(),
  {
    centered: false
  }
)

const signedIn = useSignedIn()
</script>
