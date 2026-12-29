# XBuilder Account facades technical design

Account Web and Account WeChat use the same APIs to create interactions, read progress, and submit actions. The facade
that starts an interaction returns the authorization result. When authentication spans facades, the assisting facade
handles a single third-party authentication attempt in the original interaction without creating another interaction.

This document defines integration configuration, facade bindings, cross-facade authentication, and the delivery of
authorization results for [XBuilder Account facades](../product/account-facades.md). See the
[XBuilder Account hosted interaction technical design](account-hosted-interaction.md) for interaction steps, account
operations, and authorization processing. The complete OpenAPI contract is defined in
[`docs/openapi.yaml`](../openapi.yaml) and updated alongside endpoint implementation and frontend integration.

## Implementation structure

### Backend

The Account backend resides in [goplus/builder-backend](https://github.com/goplus/builder-backend). Both facades use the
same [interaction service](account-hosted-interaction.md#backend) to manage interaction steps and enforce authorization
rules.

| Module | Responsibility |
| - | - |
| `cmd/xbuilder-backend` | Distinguish browser requests from mini program requests, validate request origins, read and write facade credentials, and return JSON or redirect the browser |
| `internal/controller` | Validate request fields and submission methods for OAuth client registration, interaction creation, action submission, and assisted authentication |
| `internal/account` | Check integration configuration, facade bindings, and sessions, manage authentication attempts, verify third-party credentials, and generate authorization responses |
| `internal/model` | Define persistence models for OAuth clients, facade bindings, sessions, and authentication attempts |

When XBuilder acts as an integrating app, its product backend creates, resumes, and cancels
[mini program sign-in requests](#sign-in-requests-in-integrating-apps). It validates callbacks, exchanges authorization
codes, and refreshes and revokes tokens on behalf of the mini program and its embedded web pages. These operations are
separate from the Account interaction service.

### Frontend

In [goplus/builder](https://github.com/goplus/builder), Account Web resides in `gui/`. The XBuilder main mini program
uses a standalone TypeScript project under `miniprogram/`.

| Module | Responsibility |
| - | - |
| `gui/src/apps/account` | Show authentication methods and interaction progress in Account Web and handle assisted authentication on the `/authenticate` page |
| `gui/src/apis/account` | Encapsulate interaction and assisted authentication requests for Account Web and select form or JSON submission based on the action and authentication method |
| `gui/src/apps/xbuilder/pages/admin` | Display and validate OAuth client settings by purpose and application type |
| `miniprogram/pages/account/index` | Handle authorization requests in the XBuilder main mini program, display interaction pages, and return results to the original caller |
| `miniprogram/pages/account/verify` | Help Account Web verify WeChat identities in the main mini program |

Account Web supports four [interaction types](account-hosted-interaction.md#interaction-creation-in-account-web):
`authorize`, `signIn`, `addIdentity`, and `removeIdentity`. Only Account Web can read the
[list of linked accounts](account-hosted-interaction.md#list-of-linked-accounts) and use `identityRef` to specify the
binding to remove.

Account WeChat creates only `authorize` interactions. The authorization page reads progress using the interaction
handle. The assisted authentication page uses an assistance reference to locate one authentication attempt. Opening the
assisted authentication page does not replace the request saved by the authorization page.

Only the initiating facade asks the user to confirm sign-in and authorization. Account WeChat follows
[Account Web's rules for displaying the account, integrating app, and permissions](account-hosted-interaction.md#account-web)
but must also verify the [original calling relationship](#restoring-the-original-calling-relationship).

Integrating apps request user authorization only through OAuth. They do not call the interaction or assisted
authentication APIs. The product module in the XBuilder main mini program and embedded pages that need separate
authorization each start sign-in through the product backend and associate the request with the original page. Even when
the product module and the Account module run in the same mini program, the product module cannot use an Account session
to access product APIs.

## Integration configuration

Integrating apps register separate OAuth clients for [different purposes](account-app-integration.md#oauth-client). For
user authorization, they register a separate client for each application type. These clients share the app's
[preauthorization settings and user grants](account-hosted-interaction.md#app-preauthorization-and-user-grants).

### OAuth client registration

The following fields in the
[OAuth client creation request and `AccountOAuthClient`](account-app-integration.md#app-and-client-management) are
immutable after creation. Neither applies to clients that support only `client_credentials`. Requests must omit fields
that do not apply. Responses omit them as well, and the corresponding columns in `account_oauth_client` are `NULL`.

| Field | PostgreSQL column | Description |
| - | - | - |
| `applicationType` | `application_type` (`smallint`) | Application type. Required for clients that support `authorization_code` |
| `wechatMiniProgramAppID` | `wechat_mini_program_app_id` (`text`) | AppID of the WeChat mini program that initiates the call and receives the callback. Required for `wechatMiniProgram` and not applicable to other types |

In both the creation request and response, `applicationType` follows `clientType` and `wechatMiniProgramAppID` follows
the redirect URI settings. The optional `reason` field for auditing comes last in the creation request.

The `clientType` field indicates whether the client can keep its credentials confidential. The `applicationType` field
determines the authorization facade and redirect URI rules. The admin console and backend enforce the following
registration rules:

| `applicationType` | `clientType` | Authorization facade | Redirect URIs |
| - | - | - | - |
| `web` | `public` or `confidential` | Account Web | HTTPS in production. HTTP loopback URIs are allowed for local development |
| `native` | `public` | Account Web | Prefer app-claimed HTTPS URIs. Other options are [private-use URI schemes based on reversed domain names](https://www.rfc-editor.org/rfc/rfc8252.html#section-7.1) and HTTP loopback IP URIs |
| `wechatMiniProgram` | `confidential` | Account WeChat | HTTPS only |

Each `wechatMiniProgram` client registers exactly one calling mini program AppID. Internal requests in the main mini
program use its own AppID. An embedded web page requesting separate authorization through its host uses a
`wechatMiniProgram` client registered with the host's AppID, not a `web` client. Changing the caller requires a new
client.

For example, native mini program pages and embedded web pages of the same product can share one client and use the
following two redirect URIs, respectively:

```json
{
  "name": "wechat",
  "clientType": "confidential",
  "applicationType": "wechatMiniProgram",
  "grantTypes": ["authorization_code", "refresh_token"],
  "redirectURIs": [
    "https://app.example.com/mini-program/callback",
    "https://app.example.com/account/callback"
  ],
  "wechatMiniProgramAppID": "wx1234567890abcdef"
}
```

### Redirect URI validation

Each client used for user authorization must register at least one full redirect URI in `redirectURIs`. When creating a
client or updating its redirect URIs, the admin console and backend validate the URIs against the rules for that
application type. URIs must not contain user information, fragments, or query parameters named `code`, `error`, or
`state`.

When accepting a PAR, the backend requires `redirect_uri` to
[match a registered URI exactly](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1). Two cases have specific
rules:

- For `web` clients, HTTPS preview URIs can also match
  [preview rules configured by operations staff](account-app-integration.md#oauth-client). The admin API exposes
  `redirectURIPatterns` as a read-only field
- For `native` clients using [HTTP loopback IP URIs](https://www.rfc-editor.org/rfc/rfc8252.html#section-7.3), only the
  port may differ. For example, an app registered with `http://127.0.0.1/callback` can submit
  `http://127.0.0.1:49152/callback` in the PAR

In all cases, the backend stores the full URI from the PAR in the interaction and the authorization code record. Both
the authorization response and the [code exchange](https://www.rfc-editor.org/rfc/rfc6749.html#section-4.1.3) must use
that URI, including the same port.

When removing a redirect URI from a mini program client, the backend records an admin audit event and invalidates all
unconsumed PARs, unfinished interactions, and unredeemed authorization codes for that client and URI. It also clears the
redirect URI and `state` retained for returning errors from affected interactions still within the
[result retention period](account-hosted-interaction.md#expiry-and-cleanup). All these changes commit in the same
transaction. Registering the URI again does not make it usable by old requests.

## Facade bindings and sessions

An interaction handle identifies one interaction, a facade binding identifies a browser or app instance, and an Account
session identifies the signed-in account. None can substitute for another. The initiating and assisting facades each use
their own instance's binding.

| Purpose | Account Web | Account WeChat |
| - | - | - |
| Locate the interaction | Interaction handle in the page URL fragment | Interaction handle saved by the Account module for this request |
| Verify the facade binding | `__Host-xbuilder-account-binding` cookie | `Account-Binding` request header |
| Verify the Account session | `__Host-xbuilder-account-session` cookie | Session credential sent in `Authorization: Bearer` |

Account Web calls the backend through same-origin `/api/*` routes and follows the existing
[browser binding](account-hosted-interaction.md#establishing-the-browser-binding) and
[request origin validation](account-hosted-interaction.md#request-protection-and-observability) rules. Account WeChat
calls `api.xbuilder.com/account/*` directly without browser cookies. The backend rejects requests that mix credentials
from the two facades. The same-origin Web proxy does not forward `Account-Binding`. The API gateway does not allow
cross-origin browser requests to set this header.

### Facade binding

The `account_facade_binding` table extends the [browser binding](account-hosted-interaction.md#browser-binding) model to
all facades. The indexed `account_interaction.facade_binding_id` column references `account_facade_binding.id`. An
interaction identifies the initiating facade through its binding record without duplicating the binding digest or facade
type.

Both `account_facade_binding` and `account_user_session` have a `facade_type` column of type `smallint NOT NULL`. The
value `0` denotes `web` and `1` denotes `wechat`.

Before its first request to the interaction or assisted authentication APIs, the Account module in the main mini program
calls [`wx.getRandomValues`](https://developers.weixin.qq.com/miniprogram/dev/api/device/crypto/wx.getRandomValues.html)
to generate 32 cryptographically secure random bytes. It encodes the value as unpadded Base64url and stores it
separately from the session credential. Pages in the same instance share one binding value and serialize reads and
writes during initialization. If the module cannot generate or store the value, it does not send the request. The
product and Account modules share a runtime. Their code and storage fall within the same application's trust boundary.

A facade binding can be associated with multiple interactions and authentication attempts. The backend stores only a
digest of the binding value. It creates or renews the binding on interaction creation or successful pairing, using the
existing [binding lifetime](account-hosted-interaction.md#expiry-and-cleanup). Signing in or rotating the session does
not change the binding value. Reading or resuming an interaction requires the original binding and facade type to match.
The handle alone cannot establish a new binding.

The main mini program uses `bindingExpiresAt` to update the expiry of the binding value used for the request. It
receives this field when creating or resuming an interaction, pairing successfully, or reading a paired attempt.
Resuming and reading do not renew the binding. If the outcome is unknown, the main mini program keeps the original value
for recovery. Concurrent responses must not shorten the lifetime or overwrite a replacement binding. Once the binding
expires, the main mini program generates a new value for new operations.

### Session changes

Both facades follow the existing [commit conditions](account-hosted-interaction.md#commit-conditions). Each interaction
records the initial `session_version` and session ID. When creating, switching, or rotating a session, the backend
increments the facade binding's `session_version`. If the interaction remains active, the backend updates the recorded
session version and session ID for this interaction only.

When the backend creates, switches, or rotates a session, it returns a new credential to the initiating facade only
after the [session change transaction](account-hosted-interaction.md#sessions-and-auditing) commits. Account Web
receives it in a session cookie. Account WeChat receives it in the `sessionToken` field of the action response and must
save it before submitting the next action. The response omits `sessionToken` when the session is reused. Reading or
resuming the interaction cannot retrieve the credential. The assisting facade never receives it. If the initiating
facade does not receive the new credential or cannot save it, the user must sign in again without repeating account
creation or identity linking.

Account WeChat sends its session credential only to the interaction endpoints, `GET /account/session`, and
`DELETE /account/session`. In the main mini program's settings, the Account module uses the latter two endpoints to show
the current account and end the current session, respectively. Neither operation creates an interaction. Product tokens
are not used or cleared.

The backend verifies the session's facade type and rejects product access tokens. The main mini program serializes
actions that can change the session. Before writing or clearing credentials, it checks the request and the original
session so late responses cannot overwrite the result of a subsequent sign-in or sign-out.

## Authorization and callbacks

The browser visits the authorization endpoint and follows
[HTTP redirects](https://www.rfc-editor.org/rfc/rfc6749.html#section-1.7) to Account Web and back to the integrating
app. [WeChat mini programs](#wechat-mini-program-integration) use platform navigation to pass authorization and callback
URLs in the same format. Mini program navigation is a convention between XBuilder and its first-party apps. It does not
change OAuth protocol parameters.

### Authorization URL

Integrating apps follow the existing
[authorization request flow](account-hosted-interaction.md#authorization-initiated-by-an-integrating-app) with PAR and
PKCE S256. Each sign-in request associates `state`, the PKCE verifier, the OAuth client, `redirect_uri`, and the
original page location with the browser or app instance that initiated sign-in. The PAR does not include a facade type,
calling mini program AppID, or third-party credentials.

With a dedicated mini program client, the integrating app's backend authenticates using `client_secret_basic` both when
submitting the PAR and when exchanging the authorization code. The `client_id` in the PAR form must match the
authenticated client. The token exchange form does not repeat `client_id`. The mini program holds neither the client
secret nor the PKCE verifier.

The PAR response includes `request_uri` and `expires_in`. The integrating app adds `client_id` and `request_uri` as
query parameters to the Account authorization endpoint for the current environment to build the full authorization URL.

Consider an embedded web page that needs separate authorization in a mini program. The integrating app's backend submits
a PAR using the [dedicated mini program client](#integration-configuration) and
`https://app.example.com/account/callback` as the redirect URI. The resulting authorization URL is:

```text
https://api.xbuilder.com/account/oauth/authorize?client_id=zl5FoWK_Daqkhgu6BfuDCw&request_uri=urn%3Aietf%3Aparams%3Aoauth%3Arequest_uri%3AOk-VA0r5PhiV-Zi_8l7dRMsPUAF3xDfsEq1v92EFE8s
```

The `request_uri` is an opaque reference returned by the backend, not an address to open. Each facade parses the query
parameters once and preserves the reference value as received.

| Facade | How it opens the authorization URL |
| - | - |
| Account Web | The browser visits `GET /account/oauth/authorize`. The backend redirects it to `/sign-in` with `302` |
| Account WeChat | The main mini program handles the URL on its local authorization page without sending an HTTP request to the Web authorization endpoint |

### Creating and resuming interactions

Both facades submit `type: "authorize"`, `clientID`, and `requestURI` to `POST /account/interactions`. Account WeChat
must also submit the `wechatMiniProgramAppID` obtained from the [current invocation](#opening-the-authorization-page).
Account Web must omit it. This field is only used to check the source. It cannot specify where to return the result. In
the example above, Account WeChat submits the following request body:

```json
{
  "type": "authorize",
  "clientID": "zl5FoWK_Daqkhgu6BfuDCw",
  "requestURI": "urn:ietf:params:oauth:request_uri:Ok-VA0r5PhiV-Zi_8l7dRMsPUAF3xDfsEq1v92EFE8s",
  "wechatMiniProgramAppID": "wx1234567890abcdef"
}
```

The backend looks up the registered [`applicationType`](#oauth-client-registration) by `clientID` and rejects any
application type supplied in the request. The Web authorization endpoint and Account Web accept only `web` and `native`
clients. Account WeChat accepts only `wechatMiniProgram` clients, and the submitted AppID must match the registered
value. If the facade does not support the application type or the caller AppID does not match, the backend returns `400`
without consuming the PAR or returning a callback URL.

An integrating app can use a given `request_uri` [only once](https://www.rfc-editor.org/rfc/rfc9126.html#section-4).
Both facades follow the same
[PAR consumption and recovery rules](account-hosted-interaction.md#par-consumption-and-recovery). Creating the
interaction returns `201`. If the user reloads the original authorization page before the facade receives a handle, the
facade can repeat the creation request while the PAR is valid. Successful recovery returns `200` and the original
interaction.

If the integrating app specifies `ui_locales` in the PAR, Account Web reads `uiLocales` from the `/sign-in` query
parameters. Account WeChat reads `uiLocales` from the response to the creation request. If the first response is lost,
the backend still reads this field from the valid PAR for the `200` response that resumes the interaction. Both facades
select the interface language in order of preference only on first entry. Neither changes the account's
`preferredLanguage`.

Once they have the handle, both facades [read progress](account-hosted-interaction.md#reading-progress) through
`GET /account/interactions/{handle}` without resubmitting `request_uri`. Interaction paths use `handle`, not `id`. Both
facades follow the same [action submission rules](account-hosted-interaction.md#submitting-actions) to set
`expectedRevision`.

Account WeChat follows the [automatic submission rules](account-hosted-interaction.md#automatic-submission) but stores
markers per mini program instance. Each instance serializes marker checks and updates by interaction `id` and submits
automatically at most once per revision. Submitting `continueToApp` also requires verifying the
[original calling relationship](#restoring-the-original-calling-relationship).

### Callback URL

The backend starts with the `redirect_uri` saved in the interaction, preserves
[existing query parameters](https://www.rfc-editor.org/rfc/rfc6749.html#section-3.1.2), and appends either `code` or
`error` along with the original `state` using the
[OAuth authorization response](https://www.rfc-editor.org/rfc/rfc6749.html#section-4.1.2) encoding rules. The following
callback URLs show approval and denial of the example request, respectively:

```text
https://app.example.com/account/callback?code=vyTviuMD-2wTUWM3ynuf81i32RA2QeyD9U7Oy4BDiYA&state=b1QNXsYUO0wCWaq_I9EhB7DzU-V8al0QYi95qyGloxM
https://app.example.com/account/callback?error=access_denied&state=b1QNXsYUO0wCWaq_I9EhB7DzU-V8al0QYi95qyGloxM
```

In authorization interactions, `continueToApp`, `approve`, `cancel`, and `returnToApp` follow the existing
[result delivery rules](account-hosted-interaction.md#returning-results). The backend delivers a callback URL only when
the interaction has ended and it is safe to return the result. The backend rechecks effective permissions when
processing `continueToApp`. If they do not cover the request, the interaction advances to `reviewPermissions` without
returning a callback URL. If the backend cannot verify which app the request belongs to or no longer trusts the redirect
URI, only the current facade shows the error.

| Facade | Submission method | Return to the integrating app | Further user action required |
| - | - | - | - |
| Account Web | Same-origin form | The backend redirects the browser to the callback URL with `303` | The backend redirects the browser to the original interaction page with `303` |
| Account WeChat | JSON | The backend returns `200` and an object containing only `url`. The main mini program [returns the full callback URL to the original caller](#delivering-and-validating-the-callback) | The backend returns `200` and the latest interaction state without `url` |

Mini program action responses do not return the OAuth parameters `code`, `error`, or `state` as separate fields. Reading
or resuming an interaction or resubmitting an action cannot retrieve an authorization code that has already been issued.

The integrating app validates the response according to the
[callback parameter rules](account-hosted-interaction.md#integrating-apps). It matches `state` exactly against pending
sign-in requests and checks the redirect URI.

On an OAuth error, the app ends the sign-in request without exchanging a code. On success, it calls
`POST /account/oauth/token` with the original client, PKCE verifier, and `redirect_uri` used in the PAR. The
`redirect_uri` for the exchange does not include the appended `code` and `state`.

## Third-party authentication

### Authentication attempt data model

A unique index on `interaction_id` ensures that `account_interaction_attempt` stores only the current attempt for each
interaction. The table below covers authentication methods and assisted authentication. All other fields follow the
[third-party authentication attempt model](account-hosted-interaction.md#third-party-authentication-attempt).

| Field | PostgreSQL type | Meaning |
| - | - | - |
| `method` | `smallint` | Method selected at the start of authentication. Together with `provider` and `client_id`, it determines which third-party application to use |
| `assistance_reference` | `text`, nullable | Random reference the assisting facade uses to locate the attempt. The browser also uses it to return to the assisted authentication page after the callback |
| `verification_code_hash` | `bytea`, nullable | Digest of the verification code stored until pairing |
| `verification_failures` | `smallint` | Number of incorrect verification code submissions, initialized to 0 |
| `helper_binding_id` | `bigint`, nullable | Assisting facade's binding established on successful pairing, referencing `account_facade_binding.id` |
| `callback_url` | `text`, nullable | Fixed callback URL selected when creating a browser authentication attempt. Null for `wx.login` |
| `state_hash` | `bytea`, nullable | Digest of the single-use `state` generated when redirecting the browser to the provider. Null before the redirect and for `wx.login` |
| `consumed_at` | `timestamptz`, nullable | Time the backend accepted the third-party callback or WeChat mini program credential, independent of the pairing time |

Create a unique index on non-null `assistance_reference` values and an index on `helper_binding_id`. Keep the unique
index on `state_hash`. The backend uses `method` to determine which facade authenticates the user and how to verify the
credential. Direct authentication leaves the assistance reference, verification code digest, and assisting facade
binding unset.

The backend generates the assistance reference with `GenerateOpaqueSecret`. Following the
[short code example in RFC 8628](https://www.rfc-editor.org/rfc/rfc8628.html#section-5.1), it selects 8 characters
independently and uniformly from `BCDFGHJKLMNPQRSTVWXZ`. Codes are case-insensitive, with at most 5 checks per
authentication attempt. The backend computes a digest of the assistance reference concatenated with the uppercase
verification code. The code is only for pairing. It cannot replace third-party authentication or proof of account
control.

`interaction_revision` records the interaction revision immediately after the attempt starts. Pairing, submitting a
credential, and saving the result update only the attempt and related bindings. They do not change the interaction's
`revision` or `updatedAt`.

### Selecting an authentication method

At the `signIn`, `addIdentity`, and `proveAccountControl` steps, `providers` lists available identity providers in
registration order. It does not indicate which third-party accounts are linked to the target account. Each entry retains
`name`, `displayName`, and `enabled` from `AccountIdentityProvider` and adds a nonempty `methods` array listing the
authentication methods available in the current facade. The `enabled` field still indicates only whether the deployment
enables the provider. The individual `provider` field, list of linked accounts, and identity details shown to
administrators do not include `methods`.

| `method` | Initiating facade | Authentication method |
| - | - | - |
| `redirect` | Account Web | Open the authorization page of a provider other than WeChat in the current browser |
| `wechatWebsite` | Account Web | Scan a QR code for WeChat website application sign-in |
| `wechatServiceAccount` | Account Web | Use service account web authorization in WeChat's built-in browser |
| `wechatLogin` | Account WeChat | Call `wx.login` in the main mini program |
| `assistedWeb` | Account Web or Account WeChat | Copy the link to the system browser and authenticate with a provider other than WeChat in Account Web |
| `assistedWeChat` | Account Web | Open the main mini program through a URL Link to authenticate with WeChat |

The backend filters methods by the current step, the
[user's environment](../product/account-facades.md#sign-in-methods-and-authentication-methods), and the enabled
third-party applications. It omits providers with no available methods. Browser information is used only for filtering,
not as evidence of authentication. For example, to comply with
[Google's browser requirements for authorization](https://developers.google.com/identity/protocols/oauth2/policies#browsers),
Account Web offers `assistedWeb` for Google in WeChat's built-in browser instead of opening the Google authorization
page directly.

Before the user chooses a method, the initiating facade explains where authentication takes place and how to return.
Password sign-in and password verification for proof of account control both take place in the initiating facade without
creating a third-party authentication attempt.

### WeChat application configuration

The website application, service account, and main mini program share the `wechat` identity provider. The backend
configures a separate AppID and AppSecret for each. It does not use the integrating mini program's AppID to verify
WeChat identities or require the integrating app to provide a WeChat AppSecret.

| `method` | Application | Verification method |
| - | - | - |
| `wechatWebsite` | WeChat website application | Website application sign-in with `snsapi_login` |
| `wechatServiceAccount` | Verified service account | [Web authorization](https://developers.weixin.qq.com/doc/service/guide/h5/auth.html) with `snsapi_userinfo` |
| `wechatLogin`, `assistedWeChat` | XBuilder main mini program | Call [`code2Session`](https://developers.weixin.qq.com/miniprogram/dev/server/API/user-login/api_code2session.html) to verify the credential obtained by the main mini program |

Both the website application and the service account use `/api/identity-providers/wechat/callback` on Account Web. The
service account must configure the Account Web domain as its web authorization domain. The backend selects the original
configuration using the `method` and `client_id` stored in the authentication attempt, not the browser that sends the
callback.

The service account authorization URL must encode `appid`, `redirect_uri`, `response_type`, `scope`, and `state` in that
order and end with `#wechat_redirect`. To meet the service account's requirement that `state` contain only letters and
digits, the backend encodes 32 cryptographically secure random bytes as 64 hexadecimal characters and stores the digest
as usual.

All three WeChat applications are linked to the same WeChat Open Platform account. The backend identifies WeChat
identities through the
[UnionID mechanism](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/union-id.html).
Authentication fails if `unionid` is missing. The backend uses `openid` only for source records and
[legacy mappings](account-hosted-interaction.md#identity-lookup-and-source-records) for the corresponding application.
When [unlinking a third-party account](account-hosted-interaction.md#unlinking-a-third-party-account), the backend
counts identity bindings, not source records.

`code2Session` does not return a display name or avatar. For WeChat identities verified in the main mini program, both
`displayName` and `avatar` are `null` in `authenticatedIdentity` or `pendingIdentity`. When the user chooses to
[create an account](account-hosted-interaction.md#account-creation), the backend suggests a randomly generated username
and provides a default avatar. The `profileSuggestion.displayName` field is `null`. The display name follows the
username until the user edits the display name.

### Starting authentication

When the initiating facade submits `authenticate`, it sets `providerName` to the selected provider's `name` and `method`
to one of its `methods`. The backend determines the authentication purpose from the current step. It returns `400` for
an invalid combination of provider and method. The `retryAuthentication` action accepts neither field. It reuses the
original provider, method, and purpose. If that method is no longer available, the backend omits `retryAuthentication`
from `actions` and the user must choose another method.

The frontend determines the submission method from the user's selected `method` on the first attempt and the current
attempt's `method` on retry. The backend applies the same rule to validate the request media type.

| Scenario | Submission method for `authenticate` and `retryAuthentication` | Result |
| - | - | - |
| Direct authentication in Account Web | Same-origin form | Redirect the browser to the third-party authorization page with `303` |
| Direct authentication in Account WeChat | JSON | Return the interaction state with `submitWeChatCode` in `actions` |
| Either facade requests assistance | JSON | Return the interaction state, authentication link, and verification code. The initiating facade keeps the original page open |

For `assistedWeChat`, the main mini program must have published `pages/account/verify` and have
[permission to generate URL Links](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/url-link.html).
After preliminary validation and rate limiting, the backend calls the
[URL Link API](https://developers.weixin.qq.com/miniprogram/dev/server/API/qrcode-link/url-link/api_generateurllink.html)
outside the transaction. The `path` points to the assisted authentication page and `query` carries only `reference`. If
link generation fails, the backend does not create or replace an attempt. A URL Link only opens the assisted
authentication page. It does not establish a calling relationship between mini programs or extend the attempt lifetime.

For all methods, the backend rechecks the interaction revision and action, advances the interaction to
`awaitAuthentication`, increments the revision, and creates or replaces the
[authentication attempt](account-hosted-interaction.md#third-party-authentication-attempt) in one transaction. If the
transaction rolls back, the generated link has no matching valid attempt.

At `awaitAuthentication`, `purpose` is the authentication purpose: `signIn`, `addIdentity`, or `proveAccountControl`.
The `provider` and `method` fields identify the provider and authentication method for this attempt. The
`attemptExpiresAt` field gives its expiry time. For assisted authentication, the response also includes `paired` to
indicate whether the attempt is bound to an assisting facade. The backend derives it from `helper_binding_id`.

After the transaction commits, the backend returns `assistance.url` and `assistance.verificationCode` only in the
response to the action that starts or retries assisted authentication. The link contains only a random assistance
reference, never the verification code, interaction handle, PAR reference, facade binding value, or session credential.
The initiating facade keeps the link and code only in the current page's memory. Copying the link does not copy the
code. The page stops showing both as soon as it learns that pairing succeeded or the attempt ended.

The initiating facade reads the interaction again if the page reloads or the response to a request to start or retry
assisted authentication is lost. It first checks `actions` for an action to
[process the authentication result](#processing-authentication-results). If the attempt is still valid and has no
result, `paired` set to `true` means the user can keep waiting. If the link or code is lost before pairing, the user can
retry or choose another method as allowed by `actions`. The page does not replace the attempt automatically.

### Assisted authentication APIs

Account Web's `/authenticate` page and the main mini program's `pages/account/verify` page use the following APIs for
assisted authentication. The `reference` identifies a single attempt. The assisting facade never receives the original
interaction's `id`, `handle`, or `revision` and does not submit `expectedRevision`.

| Endpoint | Responsibility |
| - | - |
| `GET /account/authentication-attempts/{reference}` | Read the description, status, and available actions for this attempt |
| `POST /account/authentication-attempts/{reference}/actions` | Submit an assisted authentication action specified by `action`. Update only this attempt and the assisting facade's binding |

Successful reads and JSON action submissions return `200` and the state of this attempt:

- `sourceFacade` identifies the initiating facade type, either `web` or `wechat`. `interactionType` is the original
  interaction's `type`
- `purpose` and `provider` identify the authentication purpose and identity provider, matching the fields the initiating
  facade receives at `awaitAuthentication`
- `status` describes the state of the attempt. Its `expiresAt` matches `attemptExpiresAt` in the original interaction
- `actions` lists the actions the assisting facade can submit
- Only `authorize` interactions include `app`, which contains only `displayName`
- When the main mini program pairs successfully or reads a paired attempt, the response also includes `bindingExpiresAt`
  for the [facade binding](#facade-binding)

The assisting facade receives no `scope`, account information, third-party profile data, or progress details from the
original interaction.

The backend derives `status` from the current attempt rather than storing it separately. When `result` is present,
success, cancellation, and failure correspond to `completed`, `cancelled`, and `failed`, respectively. Without a result,
a non-null `consumed_at` means verification is in progress (`processing`). Otherwise the attempt is waiting for
authentication (`pending`).

If the user reaches the limit on incorrect codes or cancels in the assisting facade, the backend records failure or
cancellation directly. The `consumed_at` field remains null.

The assisted authentication page offers only the actions listed in `actions`. The backend accepts the following actions
only while the original interaction is waiting for this attempt, the attempt has not expired, and `status` is `pending`.
If no actions are available, `actions` is an empty array.

| `action` | When available | Input and handling |
| - | - | - |
| `confirm` | Not yet paired and the current facade supports this authentication method | Submit `verificationCode` as JSON. On successful pairing, return the available actions |
| `authenticate` | Browser paired, redirect not yet started | Submit a same-origin form. The backend redirects the browser to the specified provider's authorization page with `303` |
| `submitWeChatCode` | Main mini program paired | Submit the `code` obtained from this call to `wx.login` as JSON |
| `cancel` | Paired | Submit JSON to cancel only this authentication attempt |

### Pairing the assisting facade

Opening the authentication link for the first time only loads the description. It does not establish a binding or start
authentication. Users can open `/authenticate` in Account Web directly or return to it after a third-party callback.
Without a valid reference, the page directs the user back to the initiating facade instead of starting local sign-in.

Before pairing, the backend applies the [authentication method selection rules](#selecting-an-authentication-method) to
check whether the current browser supports authentication with the specified provider. If not, the read request returns
`200` with `status` set to `pending` and an empty `actions` array. The page hides the verification code field and
directs the user to open the original link in a supported browser.

The assisted authentication page shows the initiating facade, identity provider, and purpose of authentication. It
explains that the initiating facade will show the accounts involved after verification. For `authorize` interactions, it
names the integrating app only in the purpose description, using `app.displayName`. The page asks the user to
[check that they initiated the operation](https://www.rfc-editor.org/rfc/rfc8628.html#section-5.4) and not to enter a
code supplied by someone else.

When `purpose` is `proveAccountControl`, the page uses `interactionType` to explain why verification is required. For
`removeIdentity`, the user is verifying control before unlinking. For other interaction types, the user is verifying
control before linking. The user cannot
[prove account control](../product/account-hosted-interaction.md#authentication-methods) with the account being linked
but can use the account being unlinked if it is still available for sign-in.

When Account Web submits `confirm`, the backend validates the request origin and ignores any Account session the browser
sends automatically. The page submits the redirect form only after successful pairing. Account WeChat uses the main
mini program's binding value without submitting a session credential.

On `confirm`, the backend checks the assisting facade type, original interaction revision, and attempt expiry. If the
attempt is still eligible for pairing, the backend rechecks whether the current facade supports the authentication
method. If not, it returns `409` without establishing a binding or counting a failed code entry. In one transaction, the
backend verifies the code, creates or renews the facade binding, records `helper_binding_id`, and clears the code
digest. At most one concurrent pairing request can succeed.

For an incorrect code, the backend increments the failure count without establishing a binding. If retries remain, it
returns `200` with the current assisted authentication state and sets `fieldErrors.verificationCode` to `invalid` in
this response. At the limit, it clears the digest, marks the attempt as failed, disables the link, and returns `404`.

After pairing, only the original assisting facade can continue using the reference and binding. Based on the returned
`actions`, the page immediately submits the redirect form or calls `wx.login`. Before redirecting the browser, the
backend rechecks provider availability and allows `state_hash` to be written only once.

When the user refreshes the page or reopens the link after pairing, the page reads the state again. It does not ask for
the verification code again, repeat the redirect automatically, or call `wx.login` automatically.

| State after refresh or reopening | Assisted authentication page behavior |
| - | - |
| `authenticate` or `submitWeChatCode` is available | Submit the redirect form or call `wx.login` when the user chooses to continue |
| `status` is `pending` and `actions` contains only `cancel` | Ask the user to finish authentication on the third-party page already open. If they cannot continue, direct them back to the initiating facade to retry |
| `status` is `processing` | Do not submit the credential again. Direct the user back to the initiating facade to check progress |
| `status` is `completed`, `cancelled`, or `failed` | Show the outcome and direct the user back to the initiating facade without offering sign-in or authorization actions |

The assisted authentication APIs follow the
[interaction API error handling rules](account-hosted-interaction.md#error-handling). If the reference does not exist,
is disabled, has expired, or does not match the binding, the backend returns `404`. The page directs the user back to
the initiating facade to check progress without inferring the result. If a JSON action no longer applies, the backend
returns `409`. The page reads the state again without replaying the action. For a recoverable form submission conflict,
the backend checks the origin and binding before redirecting the browser to the original assisted authentication page
with `303`.

### Credential verification

Direct and assisted browser authentication share the same
[third-party callbacks](account-hosted-interaction.md#third-party-authentication). The backend locates the attempt by
its single-use `state`. For direct authentication it checks the initiating browser's binding. For assisted
authentication it checks `helper_binding_id`. Cross-site `form_post` responses from Apple and other providers use the
existing same-origin relay.

After saving the result, the backend redirects the browser with `303` to the original interaction page for direct
authentication or to `/authenticate#reference={reference}` for assisted authentication. If `state` was consumed but the
result is unknown or could not be saved, the backend makes the same redirect only if it can verify that the original
binding, interaction, and attempt are still valid. Otherwise it displays an error locally. The backend must not expose
the original interaction handle to the assisting browser.

For direct authentication in the main mini program, the interaction's `actions` includes `submitWeChatCode` only while
the current `wechatLogin` attempt is valid, no credential has been accepted, and there is no result. For assisted
authentication, the main mini program uses the `actions` returned by the
[assisted authentication APIs](#assisted-authentication-apis).

After the user selects WeChat authentication or completes pairing, the main mini program calls
[`wx.login`](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.login.html) if credential submission
is allowed. The returned `code` is a WeChat sign-in credential, not the authorization code Account issues to the
integrating app. The main mini program submits `submitWeChatCode` as JSON without constructing a browser callback or
`state`.

| Authentication method | Endpoint | Request fields |
| - | - | - |
| Direct | `POST /account/interactions/{handle}/actions` | `action`, `code`, and `expectedRevision` from the time of the `wx.login` call |
| Assisted | `POST /account/authentication-attempts/{reference}/actions` | `action` and `code` |

If the user has chosen another method, retried, or cancelled, the main mini program discards late credentials rather
than submitting them to a new attempt. If `wx.login` fails or the user closes the page before it receives a credential,
the main mini program reads progress again when the user returns. It calls `wx.login` again only if `submitWeChatCode`
is still available and the user chooses to continue.

Third-party callbacks and WeChat mini program credentials follow the
[same transaction boundaries](account-hosted-interaction.md#third-party-authentication). In the first transaction, the
backend checks the facade binding, attempt ID, interaction revision, authentication purpose, and expiry. It records the
acceptance time only if both `consumed_at` and `result` are null. After the transaction commits, the backend verifies
the credential outside the transaction using the original configuration. Before saving the result, it reacquires the
locks and checks that the original interaction is still waiting for the same attempt. If the outcome is unknown, the
backend does not submit the credential again. The user can retry or choose another method in the initiating facade.

For direct authentication, `submitWeChatCode` returns the interaction state. For assisted authentication, it returns
only the state of the attempt.

### Processing authentication results

Account Web reads the original interaction when the page becomes visible again or is restored from the browser cache. On
`App.onShow`, Account WeChat resumes only the interaction associated with the current authorization page. Users can also
check the result manually. At `attemptExpiresAt`, the page reads progress again. It does not poll the assisted
authentication APIs. The available `actions` can change even within the same interaction revision. The page uses only
the latest response for the current interaction and does not replay actions after a revision conflict.

At `awaitAuthentication`, the backend includes `continueAuthentication` in `actions` only while the attempt is valid and
`result` is not null. The initiating facade follows the
[automatic submission rules](account-hosted-interaction.md#automatic-submission) and submits only `action` and
`expectedRevision`. Account Web uses a same-origin form for direct authentication results and JSON for assisted
authentication results. Account WeChat always uses JSON.

The backend rechecks the initiating facade's binding, current session, interaction revision, authentication attempt, and
available actions. It processes the result according to the
[original authentication purpose](account-hosted-interaction.md#identity-lookup-and-source-records) and deletes the
attempt in the transaction that advances the interaction. This action does not change the session or return
`sessionToken`.

If the provider has been disabled, the user cancelled authentication, or verification failed, the interaction returns to
the step that started authentication. Returning to account control verification preserves the pending identity and any
established target account.

### Identity details for assisted authentication

The backend returns `authenticatedIdentity` to the initiating facade only in the cases below so the user can check the
third-party identity verified during this attempt. It has the same
[third-party identity fields](account-hosted-interaction.md#reading-progress) as `pendingIdentity`: `provider`,
`displayName`, and `avatar`, in that order.

| Step | When returned | Where to show it |
| - | - | - |
| `confirmSignIn` | Assisted sign-in with a bound identity | Identify the third-party account used for sign-in below `verifiedAccount` |
| `confirmLink`, `confirmRemoval` | Valid proof of account control obtained through assisted authentication | Identify the third-party account used for verification next to the account being linked or unlinked |

When processing `continueAuthentication`, the backend reads the third-party identity details from the current attempt's
`result`. For sign-in, it uses the source data in `pending_identity`. For account control verification, it stores the
display details with `control_proof`. Both records include the authentication method. The backend uses only a
[preview reference](account-hosted-interaction.md#account-creation) to display the avatar. If the display name or avatar
preview is unavailable, the corresponding field is `null`.

`pendingIdentity` represents the identity used to create an account or to link to an existing one. Verifying account
control does not replace the pending identity, even when both identities come from the same provider.

After the proof becomes invalid, the user repeats verification, or the account operation completes, responses omit the
previous `authenticatedIdentity`. The initiating facade updates the page from the latest response without retaining
earlier details.

### Lifetime of assisted authentication results

When an assisted authentication result becomes a pending identity, the backend keeps the original attempt's expiry in
`pending_identity` and returns it as `attemptExpiresAt`. To use that identity, the user must complete an action listed
for the current step before that deadline:

| Step | Action using the identity | Fields omitted after expiry | Actions available after expiry |
| - | - | - | - |
| `confirmSignIn` | `confirmSignIn` | `verifiedAccount`, `authenticatedIdentity` | `chooseSignInMethod`, `cancel` |
| `resolveIdentity` | `createAccount` or `linkAccount` | `pendingIdentity`, `profileSuggestion` | `chooseSignInMethod`, `cancel` |
| `proveAccountControl` in an `addIdentity` interaction | `authenticate` or `proveWithPassword` | `pendingIdentity` | `chooseProvider`, `cancel` |

The backend rechecks the deadline [at commit](account-hosted-interaction.md#commit-conditions). After the action
succeeds, the [interaction lifetime](account-hosted-interaction.md#expiry-and-cleanup) applies to any identity still
pending a link. The backend no longer returns the original `attemptExpiresAt`. Checking a username, retrying an avatar
preview, or refreshing the page does not change the deadline.

Once the pending identity expires, the backend omits `attemptExpiresAt` and the fields listed above. If the
`verifiedAccount` or `pendingIdentity` expected for the current step is missing, the page asks the user to authenticate
again and offers the back and cancel actions in `actions`. Submitting an action that depends on the expired identity
results in an [action conflict](account-hosted-interaction.md#error-handling). The page rereads progress.

The lifetime of [proof of account control](account-hosted-interaction.md#proof-of-account-control) starts at successful
authentication. Processing the result does not extend it.

### Concurrency and cleanup

Writes follow the [interaction service's lock order](account-hosted-interaction.md#reads-and-lock-order). When both
facade bindings need to be locked, lock them in ascending order of binding ID before locking the interaction and current
attempt. The assisting facade cannot change the original interaction's pending identity, target account, session, or
authorization.

While waiting for authentication, during credential verification, or after a result is available, the user can choose
another method, retry, or cancel as permitted by `actions` in the initiating facade. The backend deletes the previous
attempt in the same transaction, invalidating its link, verification code, and result. Late callbacks and verification
results cannot update the new attempt. Cancellation in the assisting facade only records cancellation of this attempt.
It does not deny authorization to the integrating app.

The assistance reference and verification code expire with the
[authentication attempt](account-hosted-interaction.md#expiry-and-cleanup). Pairing and credential submission do not
extend the lifetime. Before deleting an expired binding, the cleanup task must check that no interaction or assisted
authentication attempt still references it.

The assisted authentication pages and APIs follow the existing
[request and data protection rules](account-hosted-interaction.md#request-protection-and-observability). Assistance
references, verification codes, binding values, session credentials, and WeChat credentials must stay out of logs,
monitoring, audit records, and analytics tools. The backend neither stores nor returns `session_key`. Assisted
authentication itself makes no account changes. When the user submits an account operation in the initiating facade, the
backend records the audit event in the account change transaction.

### Example: linking an identity to an existing account in a mini program

A user signing in to the XAtom mini program wants to link an unbound WeChat identity to the XBuilder account they
normally access through GitHub. The user has no active session in Account WeChat. XAtom requests only
`account:user:read`. The account has no grant for XAtom, and XAtom has no preauthorized permissions.

The interaction has two successive authentication attempts. Account WeChat verifies the WeChat identity directly, and
Account Web assists with GitHub authentication.

| Action | Interaction revision | Current step |
| - | - | - |
| Create an `authorize` interaction | 1 | `signIn` |
| Submit `authenticate` with `wechatLogin` | 2 | `awaitAuthentication` |
| Submit `submitWeChatCode`. The backend saves the authentication result | 2 | `awaitAuthentication` |
| Automatically submit `continueAuthentication`. The backend finds that the WeChat identity is unbound | 3 | `resolveIdentity` |
| Submit `linkAccount` with `targetSource` set to `authentication` | 4 | `proveAccountControl` |

The user chooses GitHub to prove account control. Account WeChat submits the following request to
`POST /account/interactions/{handle}/actions`:

```json
{
  "action": "authenticate",
  "providerName": "github",
  "method": "assistedWeb",
  "expectedRevision": 4
}
```

The interaction advances to `awaitAuthentication` at revision 5. The response includes the following `assistance`
object:

```json
{
  "url": "https://account.xbuilder.com/authenticate#reference=GF93KaNSY0bsAH9egRzSgOBZhVv4YBtabGwuW4n4AYA",
  "verificationCode": "VFKQWXRP"
}
```

The user opens the authentication link in the system browser. Account Web reads `reference` from the URL fragment and
calls `GET /account/authentication-attempts/{reference}` through the same-origin proxy to retrieve the details of this
attempt:

```json
{
  "sourceFacade": "wechat",
  "interactionType": "authorize",
  "purpose": "proveAccountControl",
  "provider": { "name": "github", "displayName": "GitHub", "enabled": true },
  "status": "pending",
  "expiresAt": "2026-07-08T10:05:00Z",
  "actions": ["confirm"],
  "app": { "displayName": "XAtom" }
}
```

After the user checks the requesting app and purpose and enters the verification code, Account Web submits the following
request to `POST /account/authentication-attempts/{reference}/actions`:

```json
{
  "action": "confirm",
  "verificationCode": "VFKQWXRP"
}
```

After pairing, Account Web submits a form with `action=authenticate` to the same endpoint. The browser redirects to
GitHub. On success, the original interaction remains at revision 5. When the user returns, Account WeChat reads
progress, finds `continueAuthentication` in `actions`, and automatically submits the following to the original
interaction:

```json
{
  "action": "continueAuthentication",
  "expectedRevision": 5
}
```

The backend identifies the target account from the bound GitHub identity and issues proof of account control. The
interaction advances to `confirmLink` at revision 6. The page shows the WeChat account to link (`pendingIdentity`) and
the target XBuilder account (`targetAccount`). It also identifies the GitHub account used for verification
(`authenticatedIdentity`).

Once the user confirms the link, the backend creates a session, increments the interaction revision to 7, and determines
the next step under the [user authorization rules](account-hosted-interaction.md#user-grants-and-authorization-codes).
Account WeChat saves the new session credential and verifies the original calling relationship before acting on the
`step` returned in the response:

- In this example, `step` is `reviewPermissions`. The user decides whether to let XAtom view their profile
- If an administrator had preauthorized XAtom for `account:user:read`, `step` would be `completeAuthorization` and
  Account WeChat would automatically submit `continueToApp`

## WeChat mini program integration

### Opening the authorization page

To request authorization across mini programs, the user clicks or taps the sign-in button in the integrating mini
program to open the authorization page in the XBuilder main mini program. The integrating mini program calls
[`wx.navigateToMiniProgram`](https://developers.weixin.qq.com/miniprogram/dev/api/navigate/wx.navigateToMiniProgram.html)
for full-screen mode. With a registered
[half-screen calling relationship](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/openEmbeddedMiniProgram.html),
it can also call
[`wx.openEmbeddedMiniProgram`](https://developers.weixin.qq.com/miniprogram/dev/api/navigate/wx.openEmbeddedMiniProgram.html).
Both calls use the preconfigured AppID and page path of the main mini program and pass the full authorization URL in
`extraData.url`.

If the conditions for half-screen mode are not met, WeChat may open the page in full-screen mode instead. The main mini
program uses the half-screen layout only if `apiCategory` in the current entry parameters is `embedded`. If the user
cancels navigation, the integrating mini program ends the sign-in request without treating the cancellation as a denial
of authorization.

| Invocation | Source of the calling mini program AppID and authorization URL |
| - | - |
| From another mini program | Read `referrerInfo.appId` and `referrerInfo.extraData.url` only if the scene code for the [current entry event](https://developers.weixin.qq.com/miniprogram/dev/api/base/app/life-cycle/wx.getEnterOptionsSync.html) is `1037` |
| Within the main mini program | Read the authorization URL from the local sign-in request saved by the product module or [web page host](#web-pages-inside-mini-programs). The caller's AppID is the main mini program's own AppID |

Account WeChat accepts only the HTTPS authorization endpoint configured for the current environment. The host, port, and
path must match the configuration. The URL must not contain user information or a fragment. The only query parameters
allowed are `client_id` and `request_uri`. Each must occur exactly once and have a nonempty value. If validation fails,
Account WeChat rejects the request locally without opening an external page.

The main mini program cannot take the caller's AppID from the authorization URL or treat an external request with no
source as an internal request. The Account backend checks the AppID submitted by the main mini program against the
[registered value](#integration-configuration), but the request body or facade credentials alone cannot verify the
WeChat calling relationship. The main mini program checks the source reported by the platform and the actual recipient
of the result.

### Restoring the original calling relationship

For each interaction handle, the main mini program saves the invocation type, caller's AppID, and a digest of the
original authorization URL. For an internal request, it also records the initiating module or page. Even requests from
the same mini program need separate records. The latest entry parameters must not overwrite earlier records. The main
mini program clears a record once the interaction has ended and no result remains to be returned.

When the user returns from the system browser, the main mini program resumes the interaction with the original handle
and binding, without using `request_uri` again. Whether it can return a result to the integrating app depends on whether
the original calling relationship is still valid:

- For calls between mini programs, the latest entry parameters returned by `wx.getEnterOptionsSync` must match the
  original scene code, caller's AppID, and authorization URL digest. A cached AppID or a page still on the navigation
  stack cannot by itself identify the recipient
- For internal calls, the local request that initiated authorization and the receiving module or page must still be
  valid. The main mini program does not use the API for returning to another mini program

The `actions` returned by the backend do not reflect the WeChat calling relationship. The main mini program checks the
original calling relationship before showing actions and again before submitting requests. If it cannot verify the
relationship:

- The page does not list permissions and neither offers nor submits `continueToApp`, `approve`, or `returnToApp`
- At `signIn`, the page uses XBuilder branding and hides "Continue" even if a session exists
- At `completeAuthorization`, the main mini program does not record an automatic submission marker
- While the interaction is active, users can perform account operations allowed by `actions` or end the interaction with
  `cancel`. The main mini program returns no result, including cancellation, to an unverified caller

If the calling relationship between mini programs is lost, the main mini program directs the user back to the original
mini program. For an active interaction, the prompt uses `app.displayName` to name the integrating app, which may differ
from the host mini program. To reopen the original authorization page:

1. The integrating mini program checks that it is still waiting for the callback and that the original authorization URL
   held in memory is still valid according to the expiry returned by the integrating app's backend.
2. The main mini program rechecks the scene code, caller's AppID, and authorization URL digest for this entry. If they
   match, it calls `GET /account/interactions/{handle}` with the original handle and binding instead of resubmitting
   `request_uri`.

If the interaction is still active, the main mini program resumes from the latest step and respects the automatic
submission marker. At `signIn`, it waits for the user to choose an account or sign-in method.

If the interaction has ended, the main mini program offers to return an error only if `returnToApp` is available and the
original calling relationship is still trusted. If it can neither resume the interaction nor return a result, the main
mini program directs the user back to the integrating mini program to start a new sign-in request. It does not generate
a new callback URL.

### Delivering and validating the callback

After receiving `url`, the main mini program checks the original calling relationship again before returning the result.
If the relationship has changed or delivery fails, the main mini program does not forward the result to another caller,
and the Account backend does not resend the authorization code.

To return to another mini program, the main mini program calls
[`wx.navigateBackMiniProgram`](https://developers.weixin.qq.com/miniprogram/dev/api/navigate/wx.navigateBackMiniProgram.html)
with the unmodified callback URL in `extraData.url`. This API can only return to the previous mini program. It cannot
specify a recipient. The integrating mini program checks the scene code and `referrerInfo.appId` in `App.onShow`. It
reads `referrerInfo.extraData.url` only if the scene code is `1038` and the source is the XBuilder main mini program.

For internal calls, the main mini program delivers the callback URL to the original product module or web page host. In
both cases, the integrating app checks the response parameters against the
[callback URL validation rules](#callback-url). Apart from the appended response parameters, the callback URL, including
its original query parameters, must exactly match the `redirect_uri` saved for the matching request. Another URI
registered for the same client cannot substitute for it.

After validation, the integrating app passes the full URL to the native sign-in module or web page for this request. If
validation fails, the app does not open the URL, try another return channel, or clear other requests.

Authorization and callback URLs must stay out of mini program persistent storage, shared content, logs, and analytics
tools. The callback URL stays in memory only during delivery and never appears in a mini program page path.

### Web pages inside mini programs

If the host mini program and the page belong to the same product, the product backend can use existing product sign-in
state to establish a product session for the trusted page. If the page needs separate authorization, the host
preconfigures its allowed OAuth client and redirect URI. The redirect URI must have the same origin as the page. The
backend of the integrating app that owns the page submits the PAR using a client registered with the host's AppID.

1. The page calls
   [`wx.miniProgram.navigateTo`](https://developers.weixin.qq.com/miniprogram/dev/component/web-view.html) to open the
   host's native sign-in page. It encodes the authorization URL, its expiry time, `state`, and the selected
   `redirect_uri` as separate navigation parameters.
2. The host checks the native page stack, `web-view` instance, and trusted product domain. It validates the
   authorization URL and checks that its `client_id` and the `redirect_uri` supplied by the page exactly match the
   original page's configuration.
3. For the original instance, the host keeps the authorization URL, its expiry time, `state`, and the redirect URI in
   memory. It passes only the authorization URL to Account WeChat. The XBuilder main mini program opens its local
   authorization page. In other hosts, the user clicks or taps to initiate a call to the main mini program.
4. The host validates the response under the [mini program callback rules](#delivering-and-validating-the-callback),
   verifies that the original page is still in the corresponding `web-view`, and opens the callback URL in that
   instance. The page reads the callback parameters, immediately removes them from the page URL, and independently
   validates the request and completes sign-in with its backend. The host does not receive the page's PKCE verifier,
   client secret, or product tokens.

Neither navigation parameters nor the URL in a `bind:load` event can establish the page's origin on their own. If the
host cannot verify the original page or correlate the request, it does not return the result to another page. The page
can query its own backend for the sign-in result but cannot rely on `postMessage` for real-time notification. If the
host does not support this integration, the user must first open the product page in the system browser and then start a
new request through the Web integration.

## Sign-in requests in integrating apps

The integrating app uses its own sign-in request to correlate the product page with the OAuth callback. It neither holds
the interaction handle nor queries Account for authorization progress. If the integrating mini program reopens the
authorization page but still receives no matching callback, the request remains pending. The mini program cannot infer
from the navigation outcome whether the interaction ended or the user denied authorization.

If the user cancels sign-in or starts over in the integrating app, the app stops accepting callbacks for the original
request. To restart sign-in, the app submits a new PAR with a fresh `state` and PKCE verifier. A native app also stops
accepting callbacks for the request if the user closes the system authentication window before a callback arrives.

### Correlating requests and callbacks

XBuilder Web follows the [browser integration rules](account-hosted-interaction.md#integrating-apps) and keeps the
request correlation data and PKCE verifier in the current tab. Native pages in the XBuilder main mini program and
XBuilder web pages that need separate authorization initiate sign-in through the XBuilder backend. The backend selects
the preconfigured client, permissions, and redirect URI for the integration and holds the client secret and PKCE
verifier.

The XBuilder backend temporarily stores mini program sign-in requests in the existing Redis instance and binds each
request to the browser or mini program instance that initiated sign-in. Web pages use a same-origin product session or
browser binding. Native pages use a random binding value private to the product module. Both are independent of the
Account facade binding. The request identifier only locates the record and cannot retrieve the sign-in result on its
own.

| Operation | XBuilder backend behavior |
| - | - |
| Prepare sign-in | Save the request binding, client, redirect URI, `state`, and PKCE verifier. After submitting the PAR, return the request identifier, authorization URL and its expiry, `state`, and redirect URI to the original instance |
| Handle the callback | Recheck the request binding, redirect URI, and `state`. Accept only requests still awaiting a callback. On an OAuth error, end the request without changing existing sign-in state |
| Exchange the authorization code | Change the request state from waiting for a callback to exchanging the code. Only the instance that successfully updates the state calls the token endpoint. Save the sign-in result on success |
| Resume sign-in | Return the saved result to the original instance. If the exchange is in progress, return the current status. Require a new sign-in request if the outcome is still unknown after the exchange deadline |
| Cancel sign-in | End the sign-in request without calling Account to cancel the interaction |

For each request, the frontend saves the destination on success and the return page on cancellation or failure. It never
reads these locations from callback parameters. The authorization URL is usable only during the PAR lifetime. The
callback waiting period must cover the full lifetime of an interaction created just before PAR expiry and its
[result retention period](account-hosted-interaction.md#expiry-and-cleanup).

Backend instances use [atomic operations](https://redis.io/docs/latest/interact/programmability/eval-intro/) in Redis to
update each record based on its current state. If the request has been cancelled, replaced, or expired before the result
can be saved, the backend revokes the tokens obtained from this exchange. Once sign-in is complete, the user signs out
to end the product's sign-in state. If the request record is lost or expires, the backend does not recreate it from a
callback or exchange the code again. Existing product sign-in state is unaffected.

### Tokens and sign-in results

XBuilder uses the [Account-issued token model](../product/account.md#first-party-apps). When a user signs in through a
mini program client, the XBuilder backend returns `clientID`, the access token, and its expiry time to the original
instance. If Account issued a refresh token, the backend returns it as well. Other integrating apps can use the
App-owned session model, keeping tokens on their own backends and returning only a product session to the frontend.

XBuilder web pages store `clientID` with the sign-in credentials in `gui/src/stores/user/signed-in.ts`. The product
module in the main mini program also stores this identifier. Token refresh and revocation use the original client rather
than inferring it from the current page's environment. Web clients continue to use `gui/src/utils/oauth`. For mini
program clients, the XBuilder backend calls `POST /account/oauth/token` and `POST /account/oauth/revoke`.

The XBuilder backend encrypts temporarily stored PKCE verifiers and tokens. It clears the verifier as soon as code
exchange is no longer needed. It retains the sign-in result no longer than the lifetime of the access token and does not
recalculate the expiry time on recovery. When a sign-in request is replaced or cancelled, the user signs out, or tokens
rotate, the backend clears the corresponding temporary result and the frontend stops accepting late responses.

## Migration and rollout

Before migration, verify the purpose and application type of each client in each deployment, including disabled clients.
An HTTPS redirect URI alone cannot distinguish web apps from native apps. Confirm any unclear uses, split clients shared
by both application types, and correct any configurations that do not meet the registration requirements before
proceeding.

Stop reads and writes from the old version before applying the following migrations in one explicit transaction. For new
required columns, set `NOT NULL` after backfilling existing rows and leave no database defaults.

- Set `facade_type` to `web` for existing sessions
- Set `application_type` to `web` or `native` as verified for each user authorization client. Leave it `NULL` for
  app-only clients and leave `wechat_mini_program_app_id` `NULL` for all existing clients

When deploying the interaction service for the first time, follow the
[database migration steps](account-hosted-interaction.md#database-and-configuration) using the
[facade binding](#facade-binding) and [authentication attempt](#authentication-attempt-data-model) models defined here.

If the `account_browser_binding` table already exists, migrate its data and the authentication attempts in the same
transaction as the session and client backfills:

- Rename `account_browser_binding` to `account_facade_binding` and `account_interaction.browser_binding_id` to
  `facade_binding_id`, preserving the foreign keys and indexes. Set `facade_type` to `web` for existing bindings
- Set `method` to `wechatWebsite` for existing WeChat authentication attempts and `redirect` for other providers. Set
  `verification_failures` to 0 for all existing attempts. Make `callback_url` and `state_hash` nullable

After migration, switch the backend, admin console, and Account Web together. Users must reload any pages still running
the old version before choosing an authentication method. Existing accounts, identity bindings, user grants, and tokens
need no migration.

When XBuilder Web reads previously stored sign-in credentials that lack `clientID`, it clears the local credentials and
prompts the user to sign in again rather than trying to refresh or revoke tokens with a different client.

All backend instances in an environment use the same third-party application configuration. Before enabling mini program
authorization, verify the [platform requirements](../product/account-facades.md#platform-requirements), configure the
main mini program's request domains, and publish its authorization page. Embedded page domains must be on the host mini
program's business domain list. Account Web offers `assistedWeChat` only after the assisted authentication page is
published and the main mini program has permission to generate URL Links.

## Verification

| Area | Key cases |
| - | - |
| Client registration | Distinguish web and native apps with HTTPS redirect URIs, validate combinations of application type, calling mini program AppID, and redirect rules, and reject changes to the type or AppID |
| Redirect URIs | Only native apps may vary the loopback IP port in a PAR. The port must match the PAR during code exchange. Only web apps may use preview rules |
| Interactions and sessions | Resume Web interactions and reuse sessions after migration, sign out of the product and Account independently, handle concurrent sign-in, account switching, and sign-out in one instance, and reject cross-instance interaction takeover or mixed credentials |
| Authentication methods | Filter methods by facade and environment, pair in a supported browser after opening the link in an unsupported one, submit forms or JSON based on the selected method, and do not switch applications to verify credentials after a configuration change |
| Assisted authentication | Concurrent pairing, incorrect codes reaching the limit, lost pairing responses, interrupted callbacks, callbacks after cancellation, stale WeChat credentials after a retry, and changed actions at the same revision. If the provider is disabled when the backend processes `continueAuthentication`, the interaction returns to the step that started authentication |
| Identity review | Automatic processing does not extend the pending identity's lifetime. Verification of account control never leads to `confirmSignIn`. Distinguish the verifying and pending identities even for the same provider. Clear the previous identity when updating progress after proof invalidation or renewed verification |
| Sign-in confirmation | Both direct and assisted sign-in with a bound identity lead to `confirmSignIn`. Only assisted sign-in returns `authenticatedIdentity`. Resuming an interaction never confirms sign-in automatically |
| Identities and bindings | Recognize one identity across all three WeChat applications, fail authentication without `unionid`, preserve the pending identity when verifying account control, and count bindings when unlinking |
| Authorization and return | Reject a facade or caller mismatch without consuming the PAR, authorize different apps in the same session, share preauthorization settings and user grants across clients of one app, remove and register a redirect URI again, and handle duplicate or missing callback parameters |
| Calling relationship | Distinguish requests from the same mini program. On loss of the relationship, do not display permissions or record an automatic submission marker for `continueToApp`. Resume from the latest step after recovery without automatically selecting an account. Never reissue a code after delivery fails. After PAR expiry, resume by handle but do not reopen the original authorization URL from the integrating mini program |
| Product sign-in | Late callbacks after the system authentication window closes, replacement of the original page, duplicate callbacks, cancellation concurrent with code exchange, recovery after a lost response, and token refresh and revocation with the original client |

Test with debugging disabled in both the mobile and desktop WeChat clients. Verify binding value generation and storage,
internal calls in the main mini program, full-screen and half-screen calls between mini programs, embedded page
authorization, and assisted authentication that takes the user to the system browser and back. Include full-screen
behavior when half-screen mode is unavailable.
