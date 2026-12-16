import { z } from 'zod'
import type {
  OAuthAPIs,
  OAuthPARParams,
  OAuthAuthorizeParams,
  OAuthExchangeTokenParams,
  OAuthRefreshTokenParams,
  OAuthRevokeTokenParams
} from '@/utils/oauth'
import { Client } from '@/apis/common/client'

const parResponse = z.object({
  request_uri: z.string().min(1),
  expires_in: z.number().int().positive()
})

const tokenResponse = z.object({
  access_token: z.string().min(1),
  token_type: z.literal('Bearer'),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().min(1)
})

class AccountOAuthApis implements OAuthAPIs {
  constructor(private client: Client) {}

  async createPAR(
    { client_id, redirect_uri, state, code_challenge, ui_locales }: OAuthPARParams,
    signal?: AbortSignal
  ) {
    const response = await this.client.postForm(
      '/oauth/par',
      {
        response_type: 'code',
        client_id,
        redirect_uri,
        state,
        code_challenge,
        code_challenge_method: 'S256',
        scope: 'account:user:read',
        ui_locales
      },
      { signal }
    )
    const result = parResponse.safeParse(response)
    if (!result.success) throw new Error('Invalid pushed authorization response')
    return result.data
  }

  buildAuthorizeUrl(params: OAuthAuthorizeParams) {
    const url = this.client.urlFor('/oauth/authorize')
    url.searchParams.set('client_id', params.client_id)
    url.searchParams.set('request_uri', params.request_uri)
    return url.toString()
  }

  private async requestToken(
    params:
      | ({ grant_type: 'authorization_code' } & OAuthExchangeTokenParams)
      | ({ grant_type: 'refresh_token' } & OAuthRefreshTokenParams)
  ) {
    const response = await this.client.postForm('/oauth/token', params)
    const result = tokenResponse.safeParse(response)
    if (!result.success) throw new Error('Invalid OAuth token response')
    return result.data
  }

  exchangeToken(params: OAuthExchangeTokenParams) {
    return this.requestToken({ grant_type: 'authorization_code', ...params })
  }

  refreshToken(params: OAuthRefreshTokenParams) {
    return this.requestToken({ grant_type: 'refresh_token', ...params })
  }

  async revokeToken(params: OAuthRevokeTokenParams) {
    await this.client.postForm('/oauth/revoke', params)
  }
}

/** Account OAuth APIs for XBuilder. */
export const accountOAuthClientForXBuilder = new Client()

export const accountOAuthApisForXBuilder: OAuthAPIs = new AccountOAuthApis(accountOAuthClientForXBuilder)
