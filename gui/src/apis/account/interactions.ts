import { accountClient, type AccountIdentityProviderName, type AccountUser } from './common'
import type { BoundIdentity, Identity, IdentityProvider } from '.'

export type CreateInteraction =
  | { type: 'authorize'; clientID: string; requestURI: string }
  | { type: 'signIn' }
  | { type: 'addIdentity' }
  | { type: 'removeIdentity'; identityRef: string }

export type AvatarSource = 'provider' | 'default'

export type InteractionAction =
  | { action: 'authenticate'; provider: AccountIdentityProviderName }
  | { action: 'signInWithPassword'; username: string; password: string }
  | { action: 'proveWithPassword'; username?: string; password: string }
  | { action: 'createAccount'; username: string; displayName: string; avatarSource: AvatarSource }
  | { action: 'linkAccount'; target: 'current' | 'existing' }
  | {
      action:
        | 'useCurrentAccount'
        | 'continueAuthentication'
        | 'retryAuthentication'
        | 'switchAccount'
        | 'retryAvatar'
        | 'confirmLink'
        | 'confirmRemoval'
        | 'chooseSignInMethod'
        | 'chooseResolution'
        | 'chooseProvider'
        | 'verifyAgain'
        | 'continueToApp'
        | 'approve'
        | 'cancel'
        | 'returnToApp'
    }

type ActiveAction = Exclude<InteractionAction['action'], 'returnToApp'> | 'checkUsername'
export type AccountSummary = Pick<AccountUser, 'username' | 'displayName' | 'avatar'>

export type ProfileSuggestion = {
  username: string
  displayName: string | null
  defaultAvatar: string
}

type InteractionStep =
  | { step: 'signIn' | 'addIdentity'; providers: IdentityProvider[] }
  | { step: 'awaitAuthentication'; provider: IdentityProvider; attemptExpiresAt: string }
  | {
      step: 'chooseAccount'
      currentAccount: AccountSummary
      verifiedAccount: AccountSummary
      pendingIdentity: Identity
    }
  | { step: 'resolveIdentity'; pendingIdentity: Identity; profileSuggestion: ProfileSuggestion }
  | {
      step: 'proveAccountControl'
      providers: IdentityProvider[]
      targetAccount?: AccountSummary
      pendingIdentity?: Identity
    }
  | { step: 'confirmLink'; targetAccount: AccountSummary; pendingIdentity: Identity }
  | { step: 'confirmRemoval'; selectedIdentity: BoundIdentity; remainingIdentities: BoundIdentity[] }
  | { step: 'confirmAccess' | 'reviewPermissions'; currentAccount: AccountSummary }

type InteractionProgress = {
  handle: string
  version: number
  expiresAt: string
  resultCode?:
    | 'authenticationCancelled'
    | 'authenticationFailed'
    | 'alreadyLinked'
    | 'identityInUse'
    | 'temporarilyUnavailable'
    | 'serverError'
}

export type FieldErrors = {
  username?: 'invalid' | 'unavailable'
  displayName?: 'invalid'
  avatarSource?: 'unavailable'
}

export type ActiveInteraction = InteractionProgress &
  InteractionStep & {
    status: 'active'
    actions: ActiveAction[]
    currentAccount?: AccountSummary
    fieldErrors?: FieldErrors
  } & (
    | { type: 'authorize'; app: { displayName: string }; scope: string }
    | { type: Exclude<CreateInteraction['type'], 'authorize'> }
  )

type UnsuccessfulStatus = 'expired' | 'invalidated' | 'failed'

export type EndedInteraction = InteractionProgress &
  (
    | { type: CreateInteraction['type']; status: 'completed' | 'cancelled' | UnsuccessfulStatus; actions: [] }
    | { type: 'authorize'; status: UnsuccessfulStatus; actions: ['returnToApp'] }
  )

export type Interaction = ActiveInteraction | EndedInteraction

export function createInteraction(input: CreateInteraction, signal: AbortSignal) {
  // Serialize only creation so tabs opened together receive the same browser binding.
  return navigator.locks.request(
    'builder-account-create-interaction',
    { signal },
    () => accountClient.post('/interactions', input, { signal }) as Promise<Interaction>
  )
}

function interactionPath(handle: string) {
  return `/interactions/${encodeURIComponent(handle)}`
}

export function readInteraction(handle: string, signal: AbortSignal) {
  return accountClient.get(interactionPath(handle), {}, { signal }) as Promise<Interaction>
}

type UsernameCheck = { available: boolean } | { fieldErrors: { username: 'invalid' } }

export function checkUsername(state: Interaction, username: string, signal: AbortSignal) {
  return accountClient.post(
    `${interactionPath(state.handle)}/actions`,
    { action: 'checkUsername', expectedVersion: state.version, username },
    { signal }
  ) as Promise<UsernameCheck>
}

function submitForm(path: string, fields: Record<string, string | number>) {
  const form = document.createElement('form')
  form.method = 'post'
  form.action = accountClient.urlFor(path).href
  form.hidden = true
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = String(value)
    form.append(input)
  }
  document.body.append(form)
  try {
    form.submit()
  } finally {
    form.remove()
  }
}

/** Returns null when the response will navigate the browser instead of returning JSON. */
export async function submitAction(state: Interaction, input: InteractionAction, signal: AbortSignal) {
  const path = `${interactionPath(state.handle)}/actions`
  const payload = { ...input, expectedVersion: state.version }
  const { action } = input
  if (
    action === 'authenticate' ||
    action === 'continueAuthentication' ||
    action === 'retryAuthentication' ||
    action === 'continueToApp' ||
    action === 'approve' ||
    action === 'returnToApp' ||
    (action === 'cancel' && state.type === 'authorize')
  ) {
    submitForm(path, payload)
    return null
  }
  // An explicit avatar retry can spend the entire default request timeout downloading the image.
  const options = action === 'retryAvatar' ? { signal, timeout: 15000 } : { signal }
  return accountClient.post(path, payload, options) as Promise<Interaction>
}
