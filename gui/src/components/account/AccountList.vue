<template>
  <ul class="account-list m-0 list-none overflow-hidden rounded-lg border border-grey-500 p-0">
    <slot />
  </ul>
</template>

<style scoped>
.account-list :deep(:is(li + li, button + button)) {
  position: relative;
}

.account-list :deep(:is(li + li, button + button))::before {
  content: '';
  position: absolute;
  inset: 0 calc(var(--ui-spacing-xl) - 1px) auto;
  height: 1px;
  background: var(--ui-color-grey-400);
  pointer-events: none;
  z-index: 1;
}
</style>
