function encodeBase64Url(bytes: Uint8Array) {
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function createRandomString(byteLength: number = 32) {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)))
}

async function createCodeChallenge(codeVerifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier))
  return encodeBase64Url(new Uint8Array(digest))
}

export type PKCEAuthorizationRequest = {
  /** CSRF protection value echoed by the authorization callback. */
  state: string
  /** PKCE code verifier kept on the client and later sent to the token endpoint. */
  codeVerifier: string
  /** S256 PKCE code challenge sent with the authorization request. */
  codeChallenge: string
}

/** Creates the browser-side state and PKCE values for an OAuth authorization request. */
export async function createPKCEAuthorizationRequest(): Promise<PKCEAuthorizationRequest> {
  const state = createRandomString()
  const codeVerifier = createRandomString(48)
  const codeChallenge = await createCodeChallenge(codeVerifier)
  return { state, codeVerifier, codeChallenge }
}

export type OAuthCallbackParams = { state: string } & ({ code: string } | { error: string })

/** Parses and validates required OAuth authorization callback query parameters. */
export function parseOAuthCallbackParams(search: string): OAuthCallbackParams {
  const params = new URLSearchParams(search)
  const states = params.getAll('state')
  const codes = params.getAll('code')
  const errors = params.getAll('error')
  if (
    states.length !== 1 ||
    states[0] === '' ||
    codes.length + errors.length !== 1 ||
    codes[0] === '' ||
    errors[0] === ''
  ) {
    throw new Error('Invalid OAuth callback parameters')
  }
  const state = states[0]
  return codes.length === 1 ? { state, code: codes[0] } : { state, error: errors[0] }
}

export type PendingOAuthAuthorization<TData extends object> = {
  /** State sent with the authorization request. */
  state: string
  /** PKCE verifier paired with the challenge sent in the authorization request. */
  codeVerifier: string
  /** App-specific data that needs to survive the redirect round trip. */
  data: TData
}

export function createPendingOAuthAuthorizationStorage<TData extends object>(storageKey: string) {
  return {
    read(): { state: unknown; codeVerifier: unknown; data: unknown } | null {
      const stored = sessionStorage.getItem(storageKey)
      if (stored == null) return null
      try {
        return JSON.parse(stored)
      } catch {
        sessionStorage.removeItem(storageKey)
        return null
      }
    },

    write(value: PendingOAuthAuthorization<TData>) {
      sessionStorage.setItem(storageKey, JSON.stringify(value))
    },

    clear() {
      sessionStorage.removeItem(storageKey)
    }
  }
}

export type OAuthPARParams = {
  /** OAuth client id issued by the authorization server. */
  client_id: string
  /** Exact redirect URI used for both authorization and token exchange. */
  redirect_uri: string
  /** CSRF protection value to be returned by the authorization callback. */
  state: string
  /** S256 PKCE code challenge. */
  code_challenge: string
  /** UI locales hint, formatted as a space-separated BCP47 language tag list. */
  ui_locales?: string
}

export type OAuthPARResponse = {
  /** PAR request URI used as request_uri in the front-channel authorization request. */
  request_uri: string
  /** Seconds until the request_uri expires, if provided by the authorization server. */
  expires_in?: number | null
}

export type OAuthAuthorizeParams = {
  /** OAuth client id issued by the authorization server. */
  client_id: string
  /** PAR request URI returned by the pushed authorization request endpoint. */
  request_uri: string
}

export type OAuthExchangeTokenParams = {
  /** OAuth client id issued by the authorization server. */
  client_id: string
  /** Redirect URI from the authorization request; OAuth servers usually require an exact match. */
  redirect_uri: string
  /** Authorization code returned by the callback. */
  code: string
  /** PKCE verifier paired with the original code challenge. */
  code_verifier: string
}

export type OAuthRefreshTokenParams = {
  /** OAuth client id issued by the authorization server. */
  client_id: string
  /** Refresh token previously returned by the token endpoint. */
  refresh_token: string
}

export enum OAuthErrorCode {
  AccessDenied = 'access_denied',
  InvalidRequest = 'invalid_request',
  InvalidClient = 'invalid_client',
  InvalidGrant = 'invalid_grant',
  UnauthorizedClient = 'unauthorized_client',
  InvalidScope = 'invalid_scope',
  UnsupportedGrantType = 'unsupported_grant_type'
}

export type OAuthTokenResponse = {
  /** Access token returned by the token endpoint. */
  access_token: string
  /** Access token lifetime in seconds. */
  expires_in: number
  /** Refresh token, when the authorization server issues one. */
  refresh_token?: string | null
  /** OAuth token type, usually Bearer. */
  token_type?: string
  /** Granted scope string, if returned by the authorization server. */
  scope?: string
}

export type OAuthRevokeTokenParams = {
  /** OAuth client id issued by the authorization server. */
  client_id: string
  /** Access or refresh token to revoke. */
  token: string
}

export type OAuthAPIs = {
  /** Create a pushed authorization request and return the request URI for the authorize URL. */
  createPAR(params: OAuthPARParams, signal?: AbortSignal): Promise<OAuthPARResponse>
  /** Build the browser-facing authorization URL. */
  buildAuthorizeUrl(params: OAuthAuthorizeParams): string
  /** Exchange an authorization callback code for tokens. */
  exchangeToken(params: OAuthExchangeTokenParams): Promise<OAuthTokenResponse>
  /** Refresh an access token using a refresh token. */
  refreshToken(params: OAuthRefreshTokenParams): Promise<OAuthTokenResponse>
  /** Revoke an access or refresh token. */
  revokeToken(params: OAuthRevokeTokenParams): Promise<void>
}

export type OAuthFlowConfig<ExtraData extends object> = {
  /** OAuth client id issued by the authorization server. */
  clientId: string
  /** Redirect URI registered with the authorization server and used during token exchange. */
  redirectUri: string
  /** Validate the app's stored request data before exchanging a code. */
  parseData: (data: unknown) => ExtraData
  /** Session storage key used for pending authorization state. */
  pendingAuthorizationStorageKey?: string
}

export type OAuthAuthorizationResult = {
  /** URL that the browser should navigate to in order to continue authorization. */
  authorizeUrl: string
}

export type CreateOAuthAuthorizationOptions<ExtraData extends object> = {
  /** Extra data to store until the OAuth callback returns */
  data: ExtraData
  /** Preferred UI locales for hosted sign-in */
  uiLocales?: string
  signal?: AbortSignal
}

export type OAuthCallbackResult<ExtraData extends object> = {
  extraData: ExtraData
} & ({ token: OAuthTokenResponse } | { error: string } | { exchangeFailed: true })

export class OAuthFlow<ExtraData extends object = object> {
  private pas: ReturnType<typeof createPendingOAuthAuthorizationStorage<ExtraData>>

  constructor(
    private apis: OAuthAPIs,
    private config: OAuthFlowConfig<ExtraData>
  ) {
    const pendingAuthorizationStorageKey =
      config.pendingAuthorizationStorageKey ?? 'builder-pending-oauth-authorization'
    this.pas = createPendingOAuthAuthorizationStorage(pendingAuthorizationStorageKey)
  }

  async createAuthorization(options: CreateOAuthAuthorizationOptions<ExtraData>): Promise<OAuthAuthorizationResult> {
    const { data, uiLocales, signal } = options
    const { state, codeVerifier, codeChallenge } = await createPKCEAuthorizationRequest()
    signal?.throwIfAborted()
    const response = await this.apis.createPAR(
      {
        client_id: this.config.clientId,
        redirect_uri: this.config.redirectUri,
        state,
        code_challenge: codeChallenge,
        ui_locales: uiLocales
      },
      signal
    )
    signal?.throwIfAborted()
    const authorizeUrl = this.apis.buildAuthorizeUrl({
      client_id: this.config.clientId,
      request_uri: response.request_uri
    })
    this.pas.write({ state, codeVerifier, data })
    return { authorizeUrl }
  }

  cancelAuthorization() {
    this.pas.clear()
  }

  async completeAuthorization(search: string): Promise<OAuthCallbackResult<ExtraData>> {
    const params = parseOAuthCallbackParams(search)
    const pendingAuthorization = this.pas.read()
    if (pendingAuthorization == null) throw new Error('Missing pending OAuth authorization state')
    if (pendingAuthorization.state !== params.state) throw new Error('OAuth state mismatch')

    // Consume before awaiting anything. A replay must not exchange the same code or clear a newer request.
    this.pas.clear()
    const { codeVerifier, data } = pendingAuthorization
    if (typeof codeVerifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
      throw new Error('Invalid pending OAuth code verifier')
    }
    const extraData = this.config.parseData(data)
    if ('error' in params) return { error: params.error, extraData }

    try {
      const token = await this.apis.exchangeToken({
        client_id: this.config.clientId,
        redirect_uri: this.config.redirectUri,
        code: params.code,
        code_verifier: codeVerifier
      })
      return { token, extraData }
    } catch {
      // The code may have been spent. Only the app can recover a saved sign-in result.
      return { exchangeFailed: true, extraData }
    }
  }

  refreshToken(refreshToken: string) {
    return this.apis.refreshToken({
      client_id: this.config.clientId,
      refresh_token: refreshToken
    })
  }

  revokeToken(token: string) {
    return this.apis.revokeToken({
      client_id: this.config.clientId,
      token
    })
  }
}
