import { inject, provide, type InjectionKey } from 'vue'
import type { Copilot, Round } from './copilot'

const copilotInjectionKey: InjectionKey<Copilot> = Symbol('copilot')

export function useCopilot(): Copilot {
  const copilot = inject(copilotInjectionKey)
  if (copilot == null) throw new Error('Copilot not provided')
  return copilot
}

export function provideCopilot(copilot: Copilot) {
  return provide(copilotInjectionKey, copilot)
}

export const roundKey: InjectionKey<() => Round> = Symbol('copilot-round')

export function useRoundCode() {
  const round = inject(roundKey, null)
  return () => round?.().code.value ?? null
}
