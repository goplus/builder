<template>
  <div class="account-step flex min-h-0 flex-1 flex-col gap-6">
    <div class="account-step-content min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div class="flex flex-col gap-4">
        <slot></slot>
      </div>
    </div>
    <footer class="account-step-actions flex min-h-36 shrink-0 flex-col gap-3">
      <slot name="actions"></slot>
    </footer>
  </div>
</template>
