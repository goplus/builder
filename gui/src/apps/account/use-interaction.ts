import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { getRetryAfter } from '@/apis/account'
import {
  createInteraction,
  readInteraction,
  submitAction,
  type ActiveInteraction,
  type CreateInteraction,
  type Interaction,
  type InteractionAction
} from '@/apis/account/interactions'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { useContinuation } from './continuation'
import { parseEntry } from './entry'
import { changedMethods, invalidEntry, outcomeMessage, requestError, unavailable } from './messages'
import { createProfileDraft, type ProfileDraft } from './profile'

function refreshDeadline(state: ActiveInteraction) {
  const expiresAt = Date.parse(state.expiresAt)
  if (state.step === 'awaitAuthentication') {
    const attemptExpiresAt = Date.parse(state.attemptExpiresAt)
    if (attemptExpiresAt > Date.now()) return Math.min(expiresAt, attemptExpiresAt)
  }
  return expiresAt
}

export function useInteraction() {
  const route = useRoute()
  const router = useRouter()
  const path = route.path
  const i18n = useI18n()
  const claimContinuation = useContinuation()
  const interaction = shallowRef<Interaction | null>(null)
  const draft = shallowRef<ProfileDraft | null>(null)
  const error = shallowRef<LocaleMessage | null>(null)
  const notice = shallowRef<LocaleMessage | null>(null)
  const busy = ref(false)
  const navigating = ref(false)
  const retryAfter = ref<number | null>(null)
  const homeRevision = ref(0)
  let current: AbortController | null = null
  let replacing: string | null = null

  function reset(request: AbortController | null) {
    current?.abort()
    current = request
    busy.value = request != null
    navigating.value = false
    error.value = null
    notice.value = null
    retryAfter.value = null
  }

  function begin() {
    const request = new AbortController()
    reset(request)
    return request.signal
  }

  // Our own URL cleanup already has a response. History navigation always needs a fresh read.
  async function replace(url: string) {
    if (url === route.fullPath) return
    replacing = url
    try {
      await router.replace(url)
    } finally {
      replacing = null
    }
  }

  async function display(state: Interaction, signal: AbortSignal) {
    if (signal.aborted) return
    const management = state.type === 'addIdentity' || state.type === 'removeIdentity'
    if (management !== (path === '/')) {
      error.value = invalidEntry
      return
    }
    if (state.status === 'active' && state.step === 'resolveIdentity') {
      draft.value ??= createProfileDraft(state)
    } else if (state.status !== 'active' || !state.actions.includes('chooseResolution')) {
      draft.value = null
    }
    if (state.status !== 'active' && state.type !== 'authorize') {
      if (state.type === 'signIn' && state.status === 'completed') {
        await router.replace({ path: '/', state: { signedIn: true } })
        return
      }
      await replace(path)
      if (signal.aborted) return
      if (management) {
        interaction.value = null
        notice.value = outcomeMessage(state)
        homeRevision.value++
      } else {
        interaction.value = state
      }
      return
    }
    await replace(`${path}#interaction=${state.handle}`)
    if (signal.aborted) return
    interaction.value = state
  }

  function fail(errorValue: unknown) {
    error.value = requestError(errorValue)
    retryAfter.value = getRetryAfter(errorValue)
  }

  function start(input: CreateInteraction) {
    if (busy.value) return
    return create(input, begin())
  }

  async function create(input: CreateInteraction, signal: AbortSignal) {
    try {
      await display(await createInteraction(input, signal), signal)
    } catch (e) {
      if (signal.aborted) return
      if (e instanceof ApiException && e.code === ApiExceptionCode.errorConflict && input.type === 'removeIdentity') {
        notice.value = changedMethods
        homeRevision.value++
      } else if (e instanceof ApiException && e.code === ApiExceptionCode.errorUnauthorized && path === '/') {
        await router.replace('/sign-in')
      } else if (path === '/') {
        notice.value = requestError(e)
      } else {
        fail(e)
      }
    } finally {
      if (!signal.aborted) busy.value = false
    }
  }

  async function reload() {
    const entry = parseEntry(path, route.query, route.hash)
    const previous = interaction.value
    if (entry.page !== 'resume' || previous?.handle !== entry.handle) draft.value = null
    interaction.value = null
    if (entry.page === 'invalid' || entry.page === 'home') {
      reset(null)
      if (entry.page === 'invalid') error.value = invalidEntry
      else homeRevision.value++
      return
    }
    if (entry.page === 'create') {
      if (entry.lang != null) i18n.setLang(entry.lang)
      return create(entry.input, begin())
    }
    const signal = begin()
    try {
      const state = await readInteraction(entry.handle, signal)
      if (signal.aborted) return
      // Replacing the pending identity takes multiple transitions. Do not carry a draft across missed steps.
      if (previous != null && state.version > previous.version + 1) {
        draft.value = null
      }
      await display(state, signal)
    } catch (e) {
      if (!signal.aborted) fail(e)
    } finally {
      if (!signal.aborted) busy.value = false
    }
  }

  async function submit(input: InteractionAction) {
    const state = interaction.value
    if (busy.value || state == null || !state.actions.some((action) => action === input.action)) return
    const deadline = state.status === 'active' ? refreshDeadline(state) : null
    const signal = begin()
    try {
      const next = await submitAction(state, input, signal)
      if (signal.aborted) return
      if (next == null) {
        navigating.value = true
        return
      }
      await display(next, signal)
      if (
        !signal.aborted &&
        input.action === 'confirmRemoval' &&
        next.status === 'active' &&
        next.step === 'confirmRemoval'
      ) {
        notice.value = changedMethods
      }
    } catch (e) {
      if (signal.aborted) return
      if (e instanceof ApiException && e.code === ApiExceptionCode.errorConflict) return reload()
      const message = requestError(e)
      if (message === unavailable) {
        fail(e)
      } else {
        notice.value = message
        retryAfter.value = getRetryAfter(e)
      }
    } finally {
      if (!signal.aborted && !navigating.value) {
        busy.value = false
        // The timer pauses during submission. Recover a missed deadline without replaying the action.
        if (
          interaction.value?.status === 'active' &&
          error.value == null &&
          deadline != null &&
          deadline <= Date.now()
        ) {
          void reload()
        }
      }
    }
  }

  watch(
    () => route.fullPath,
    (url) => {
      if (route.path === path && url !== replacing) void reload()
    },
    { immediate: true, flush: 'sync' }
  )

  watch([interaction, busy], async ([state, pending], _, onCleanup) => {
    if (pending || state?.status !== 'active') return
    if (state.step === 'awaitAuthentication' && state.actions.includes('continueAuthentication') && current != null) {
      const { signal } = current
      const claimed = await claimContinuation(state, signal)
      if (signal.aborted) return
      if (claimed) {
        void submit({ action: 'continueAuthentication' })
        return
      }
    }
    const delay = refreshDeadline(state) - Date.now()
    if (delay <= 0) return
    const timer = setTimeout(reload, delay)
    onCleanup(() => clearTimeout(timer))
  })

  function onPageShow(event: PageTransitionEvent) {
    if (!event.persisted) return
    const state = interaction.value
    // A cancelled or failed local sign-in has already removed its handle.
    if (state?.type === 'signIn' && state.status !== 'active') return
    void reload()
  }

  window.addEventListener('pageshow', onPageShow)
  onScopeDispose(() => {
    current?.abort()
    window.removeEventListener('pageshow', onPageShow)
  })

  return { interaction, draft, busy, navigating, notice, error, retryAfter, homeRevision, reload, start, submit }
}
