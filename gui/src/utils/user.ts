import { useSignedIn, type SignInOptions } from '@/stores/user'
import { UIConfirmDialog, useMessage, useModal } from '@/components/ui'
import { mergeSignals } from './disposable'
import { Cancelled, capture, useAction } from './exception'
import { useI18n, type LocaleMessage } from './i18n'
import { useQuery } from './query'

export const signInFailure = { en: 'Failed to start sign-in', zh: '无法开始登录' }

/** Load the current user or start sign-in on pages that require a profile. */
export function useRequiredSignedInUser(route: { fullPath: string }) {
  const signedIn = useSignedIn()
  const signIn = useAction(
    (returnTo: string, signal: AbortSignal) => signedIn.signIn({ returnTo, signal }),
    signInFailure
  )
  return useQuery({
    queryFn: async ({ signal }) => {
      const returnTo = route.fullPath
      const user = await signedIn.getUser({ signal })
      if (user != null) return user
      await signIn(returnTo, signal)
      throw new Cancelled('redirected to sign in')
    }
  })
}

/** Ensure sign-in with a confirmation dialog. */
export function useEnsureSignedIn() {
  const { t } = useI18n()
  const withConfirm = useModal(UIConfirmDialog)
  const message = useMessage()
  const signedIn = useSignedIn()

  return async (
    options: SignInOptions & {
      /** Confirmation body text; defaults to the generic sign-in prompt when omitted. */
      content?: LocaleMessage
    } = {}
  ) => {
    if (signedIn.isSignedIn) return
    options.signal?.throwIfAborted()
    const controller = new AbortController()
    const { content, ...signInOptions } = options
    const signal = mergeSignals(controller.signal, options.signal)
    try {
      await withConfirm(
        {
          title: t({ en: 'Please sign in', zh: '请先登录' }),
          content: t(
            content ?? {
              en: 'You need to sign in first to perform this action. Would you like to sign in now?',
              zh: '你需要先登录才能执行此操作。你想现在登录吗？'
            }
          ),
          confirmText: t({ en: 'Sign in', zh: '登录' }),
          confirmHandler: () => signedIn.signIn({ ...signInOptions, signal }),
          confirmErrorHandler(e) {
            if (signal.aborted || e instanceof Cancelled) return
            message.error(t(signInFailure))
            capture(e)
          }
        },
        { signal: options.signal }
      )
    } catch (e) {
      controller.abort(e)
      throw e
    }
    throw new Cancelled('redirected to sign in')
  }
}
