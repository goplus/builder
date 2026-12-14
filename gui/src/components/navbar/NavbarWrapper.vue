<template>
  <nav
    v-radar="{ name: 'navbar', desc: 'Top navigation bar' }"
    class="w-full flex justify-center text-grey-1000 [--navbar-content-width:77.5rem] desktop-large:[--navbar-content-width:93.25rem]"
  >
    <div
      class="h-12 w-full flex items-stretch justify-between gap-3"
      :class="{
        'max-w-(--navbar-content-width)': centered,
        'max-tablet:h-auto max-tablet:flex-wrap max-tablet:gap-0 max-tablet:[&>div]:h-12 max-tablet:[&>div]:basis-auto':
          standaloneEditor
      }"
    >
      <div class="basis-[30%] flex">
        <NavbarLogo />
        <slot name="left"></slot>
      </div>
      <div class="basis-[40%] flex items-center justify-center overflow-hidden">
        <slot name="center"></slot>
      </div>
      <div
        class="basis-[30%] flex items-center justify-end"
        :class="{
          'community-aligned-actions max-tablet:ml-auto': standaloneEditor,
          'mr-2': !centered && !standaloneEditor
        }"
      >
        <slot name="right"></slot>
        <NavbarNotifications v-if="signedIn.isSignedIn" :key="signedIn.username ?? undefined" />
        <slot name="after-notifications"></slot>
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
    /** Keep the editor tools full-width and align the account actions with the community navbar. */
    standaloneEditor?: boolean
  }>(),
  {
    centered: false
  }
)

const signedIn = useSignedIn()
</script>

<style scoped>
.community-aligned-actions {
  padding-right: max(0px, (100% - var(--navbar-content-width)) / 2);
}
</style>
