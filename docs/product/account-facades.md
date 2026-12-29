# XBuilder Account facades

An Account facade is the unified sign-in entry point that XBuilder Account provides on each platform. Users choose an
account or sign in and, if necessary, decide whether to authorize the app. Integrating apps request user authorization
through OAuth and do not need to integrate directly with third-party identity providers.

This document defines the product and system boundaries for XBuilder Account facades. See
[XBuilder Account hosted interaction](account-hosted-interaction.md) for account operations and authorization rules,
[app registration and integration](account-app-integration.md) for the relationship between first-party apps and OAuth
clients, and the [technical design](../develop/account-facades.md) for implementation details.

## Background and goals

Users sign in to XBuilder and other first-party apps with the same XBuilder account. Platforms differ in how they open
the sign-in page, verify third-party identities, and return authorization results. For example, users can sign in with
GitHub directly in a regular browser. In a WeChat mini program, they need to switch to the system browser to
authenticate with GitHub and then return to the mini program to continue signing in.

Goals include:

- Provide a consistent experience for sign-in, account selection, and authorization across platforms
- Let users reuse an existing sign-in session while authorizing each integrating app separately
- Let users authenticate in another facade when the current environment does not support the selected method, then
  return to the original facade to continue
- Let integrating apps use the same OAuth authorization and callback rules across platforms

Non-goals include:

- Transferring interactions or sharing session credentials between facades
- Letting integrating apps implement account interactions or handle third-party sign-in credentials
- Synchronizing sign-in state, roles, or product permissions across products

## Sign-in entry points

The initial release includes Account Web and Account WeChat. An integrating app registers separate OAuth clients for web
apps, native apps, and WeChat mini programs. Different application types can use the same facade.

| Facade | Where it runs | How apps open the authorization page |
| - | - | - |
| Account Web | `account.xbuilder.com` | Web apps use the current browser. Native apps use a [system browser or system authentication session](https://www.rfc-editor.org/rfc/rfc8252.html#section-6), not a WebView they control |
| Account WeChat | The Account module in the XBuilder main mini program | Mini programs use WeChat navigation on mobile and desktop |

All facades follow the same
[sign-in and account selection rules](account-hosted-interaction.md#sign-in-and-account-selection).

Users can also visit Account Web directly, sign in, view their profile, and link or unlink third-party accounts. These
local operations involve no integrating app, and Account issues no authorization code. Account WeChat has no standalone
sign-in or account management page.

In a future release, the main XBuilder app on iOS and Android could provide Account iOS and Account Android,
respectively, for app-to-app authorization.

## Sessions and authorization

### Account sessions and product sign-in state

An Account session records the user's sign-in state in the current browser or app instance. For example, the system
browser and WeChat's built-in browser both use Account Web. If they do not share cookies, the user must sign in
separately in each browser.

When a user visits XBuilder and then another first-party app in the same browser, they can continue with the current
account or choose another one. Switching accounts or ending the current session does not affect sessions in other
instances or change the sign-in state already established in integrating apps. Signing out of an integrating app does
not end the Account session either.

Facades do not give integrating apps session credentials. Even when the XBuilder product module and the Account module
run in the same mini program, the product module must establish its own sign-in state through its OAuth client.

### User authorization

All OAuth clients that an app uses for user authorization share the app's
[preauthorization settings](account-hosted-interaction.md#effective-permissions). A user's grant to the app also applies
across these clients.

For example, a user grants XAtom read-only access to their profile on the web and later signs in to the XAtom mini
program with the same account. If the mini program requests only read access and the grant is still active, the user
need not approve it again. If the mini program requests both read and write access, the user reviews both permissions
and decides whether to authorize XAtom.

An authorization request proceeds as follows:

1. The integrating app saves the location of the current page, pushes the authorization request to Account, and opens
   the authorization URL using the platform's navigation mechanism.
2. In the facade, the user chooses an account or signs in and, if prompted,
   [decides whether to authorize the app](account-hosted-interaction.md#authorization-confirmation).
3. The Account backend builds the callback URL from the validated redirect URI for this request and the authorization
   result. The facade that started the interaction returns the URL to the integrating app.
4. The integrating app validates the callback. On success, it exchanges the authorization code for tokens, establishes
   product sign-in state, and restores the original page.

## Sign-in methods and authentication methods

Users can sign in with a third-party identity or an admin-managed password. The same sign-in method can support
different authentication methods depending on the environment. For example, users signing in with WeChat can scan a QR
code in a desktop browser or use service account web authorization in WeChat's built-in browser.

| Environment | WeChat authentication | Other third-party authentication |
| - | - | - |
| Regular desktop browser | Scan a QR code for WeChat website application sign-in | Authenticate in the current browser |
| Mobile browser outside WeChat | Open the XBuilder main mini program through a [URL Link](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/url-link.html) | Authenticate in a supported browser |
| WeChat's built-in browser on mobile or desktop | Use service account web authorization | Authenticate in the current browser or switch to the system browser if the provider does not support the current browser |
| WeChat mini program | Authenticate in the XBuilder main mini program | Switch to Account Web in the system browser |

Other third-party sign-in methods include QQ, GitHub, Apple, Google, and X. Each facade offers only authentication
methods enabled in the current deployment and available in the current environment.

Users initiate service account web authorization without having to follow the service account first. If WeChat's
built-in browser does not support web authorization and the device supports QR code sign-in, users can also choose
WeChat website application sign-in.

When users enter a password to sign in or prove account control, they do so in the facade that started the interaction.
The integrating app never sees the password.

A WeChat account can have at most one valid binding, whether the user authenticates through the website application,
service account, or main mini program. Under the
[unlinking rules](account-hosted-interaction.md#unlinking-a-third-party-account), different WeChat accounts count
separately. A third-party account counts as available for sign-in if its binding is valid and its provider is enabled in
the current deployment, even if the current page cannot start authentication directly.

## Cross-facade authentication

When users complete [third-party authentication](account-hosted-interaction.md#third-party-authentication-attempts) in
the facade that started the interaction, it processes the result directly. If the current environment does not support
direct authentication, users can authenticate in another facade and return to the initiating facade to continue.

The initiating facade retains the original interaction. The assisting facade handles only this authentication attempt
and neither uses nor changes its own Account session. Account Web and Account WeChat can assist each other. When users
switch from WeChat's built-in browser to the system browser, the initiating and assisting facades are separate instances
of Account Web.

### Assisted authentication

Assisted authentication can be used to sign in, verify a third-party account to link, or prove control of the XBuilder
account before linking or unlinking. Before users choose an authentication method, the initiating facade explains where
authentication takes place and how to return.

1. When the user chooses assisted authentication, the initiating facade shows a verification code. For WeChat
   authentication, the user can open the main mini program directly. For authentication in the system browser, the user
   can copy an authentication link that does not include the code.
2. The assisting facade shows the initiating facade, identity provider, and purpose of authentication. It explains that
   the initiating facade will show the accounts involved after verification. For OAuth requests, the description of the
   purpose names the integrating app so the user can check the source of the request. Once the user confirms that they
   initiated the operation, they enter the verification code shown on the original page to pair the two facades.
3. The assisting facade starts third-party authentication and prompts the user to return to the initiating facade when
   it finishes.
4. When the user returns, the initiating facade processes the result automatically. This does not change the sign-in
   state, link or unlink an identity, or grant the integrating app any permissions.

After successful authentication, users review the verified third-party identity on the page for the intended operation.
They can proceed, choose another method, or cancel. What the page shows depends on the purpose of authentication:

- When signing in with a bound identity, the [sign-in confirmation page](account-hosted-interaction.md#bound-identities)
  identifies the third-party account used for sign-in below the target XBuilder account
- When creating an account or linking an identity to an existing account, the page shows the third-party account to link
- When verifying account control, the link or unlink confirmation page distinguishes the account being linked or
  unlinked from the third-party account used for verification

The page names the identity provider and uses only the display name and avatar obtained during this attempt. It omits
any missing details. For example, when the main mini program helps verify a WeChat identity, the sign-in confirmation
page shows "Verified with WeChat" below the target account.

### Linking a WeChat account with assisted authentication

A user signing in to the XAtom mini program with an unlinked WeChat account wants to keep using the XBuilder account
they normally access through GitHub. In this example, XAtom requests only read access to the user's profile. XAtom has
no preauthorized permissions and no grant for that account.

1. In Account WeChat, the user chooses to link the WeChat account to an existing account and then selects GitHub to
   [prove account control](account-hosted-interaction.md#proof-of-account-control).
2. The user copies the authentication link and opens it in the system browser. In Account Web, they check the purpose,
   enter the verification code, and authenticate with GitHub. An existing session for another account in that browser
   cannot replace GitHub authentication.
3. Back in Account WeChat, the user reviews the WeChat account to link, the target XBuilder account, and the GitHub
   account used for verification on one page. They confirm the link and sign in.
4. The user decides whether to authorize XAtom. Denying authorization does not undo the link.

Users can also [link a WeChat account](account-hosted-interaction.md#linking-a-third-party-account) to their current
XBuilder account in a mobile browser outside WeChat. In this case, the main mini program only helps verify the WeChat
account to link. If the WeChat account is not yet linked, the user must prove control of the current XBuilder account
and confirm the link after returning to Account Web. No integrating app is involved.

## WeChat mini program integration

### Platform requirements

The [WeChat Mini Program Operating Guidelines](https://developers.weixin.qq.com/miniprogram/product/index.html) require
mini programs with an account system to offer WeChat sign-in and an easy-to-find sign-out option. Signing out of an
integrating mini program ends only the product's sign-in state. Users can also end their current Account session in the
settings of the XBuilder main mini program without signing out of any integrating app.

Without permission from the platform, a product must not require users to open another mini program or app to use its
features. The ability to navigate between mini programs or a shared WeChat Open Platform account does not imply
permission.

### Entry and return

The integrating app's backend uses a dedicated mini program OAuth client to push authorization requests and exchange
authorization codes. The registered AppID identifies the mini program that receives the result. The redirect URI
identifies the module or web page that handles it. The integrating app decides which page to return to after sign-in.

| Scenario | How the user enters Account WeChat | Where the user returns |
| - | - | - |
| Another mini program requests authorization | Open the authorization page in the XBuilder main mini program from the integrating mini program | The original calling mini program |
| A product page in the XBuilder main mini program requests authorization | Open the authorization page within the same mini program | The product module or web page that initiated the request |

The user initiates authorization across mini programs by tapping or clicking. The integrating mini program can open the
main mini program in full-screen mode. It can also use half-screen mode if the two mini programs have a registered
half-screen calling relationship and the WeChat client supports it.

Account WeChat accepts authorization requests only from the registered caller. If it cannot verify the source, it does
not start authorization. When authorization ends, Account WeChat returns the callback URL only to the original caller.
Even if the user starts another sign-in request from the same mini program, the new request cannot receive the previous
result.

### Web pages inside mini programs

When the host mini program and the web page belong to the same product, the product backend can use the existing product
sign-in state to establish a product session for the trusted page without requesting authorization from Account again.

If the page needs separate authorization, the integrating app that owns the page initiates the request. The host mini
program opens Account WeChat for the trusted page. The sign-in page identifies the requesting app, not the host mini
program. The host verifies that the callback belongs to the request from that page and opens the callback URL in the
original `web-view`. The page and its backend complete sign-in. The host does not exchange the authorization code on the
page's behalf.

If the host does not support this integration, the user can open the page in the system browser and sign in again
through Account Web. The browser does not automatically pass the result back to the mini program.

## Interruption and recovery

Leaving a page or moving a mini program to the background does not cancel the operation. Returning to the foreground
does not imply that authentication or authorization succeeded. If the interaction cannot continue, the user can restart
authorization from the integrating app or restart the local operation in Account Web. Completed account operations are
unaffected.

### Resuming assisted authentication

The initiating facade checks progress when the user returns. The user can also check manually without reopening the
authentication link. Users can retry only if the original authentication method is still available.

| Situation | How to continue |
| - | - |
| Before pairing, the browser does not support the requested authentication method | Open the original link in a supported browser and enter the verification code there |
| Not yet paired | Continue with the original link and verification code. If either is lost, retry or choose another method in the initiating facade |
| Paired but authentication is incomplete | Continue in the original assisting facade without reentering the code. If that is not possible, return to the initiating facade to retry or choose another method |
| Assisted authentication succeeded and the result is still valid | Return to the initiating facade and continue from the current step without authenticating again |
| Authentication was cancelled, failed, or expired while waiting for the result | If the original interaction is still valid, retry or choose another method in the initiating facade |
| Verification expires while the user reviews the sign-in account or the identity to link | The initiating facade hides the expired identity details. The user can go back to choose a sign-in method or identity provider again, or cancel the operation |

Cancelling authentication in the assisting facade does not end the original interaction. Once the user retries or
chooses another method in the initiating facade, the previous link, verification code, and result are no longer valid.

### Resuming authorization

If the integrating app is still waiting for a callback when the user returns, the user can try to resume sign-in, start
over, or cancel. After the user starts over or cancels, the app stops accepting callbacks for the original request.

If the user closes the system authentication window before a native app receives a callback, the app ends the sign-in
request without treating the dismissal as a denial of authorization. The user can start a new sign-in request.

If the user cancels the interaction or denies authorization in the initiating facade, Account notifies the integrating
app only if the return channel is still trusted.

After an interaction expires, is invalidated, or fails, the original facade can still offer to return to the integrating
app during the [result retention period](account-hosted-interaction.md#results-and-errors), but only if it is safe to do
so. Returning delivers only the corresponding error. It does not resume the interaction.

If the callback does not arrive after Account issues a code or the outcome of code exchange is unknown, the integrating
app follows the [interruption handling rules](account-hosted-interaction.md#interruption-handling-in-integrating-apps).

### Restoring the calling relationship between mini programs

If the calling relationship between mini programs is lost, Account WeChat pauses authorization even if the effective
permissions cover the request. The user can still sign in, create an account, or link an identity in the original
interaction.

Until the original calling relationship is restored, Account WeChat uses XBuilder branding on the sign-in page. It does
not list permissions or offer the option to continue to the app or approve the request. The page explains that
authorization is temporarily unavailable and directs the user back to the integrating mini program.

Expiry of the authorization URL does not affect an interaction in progress. Users can reopen the original authorization
page from the integrating mini program only if it is still waiting for the callback and the original authorization URL
is valid. Once the URL expires, the integrating mini program no longer offers this option. Users can start a new sign-in
request.

When the page reopens, the main mini program verifies that the caller and request match the originals before reading the
interaction's progress:

| Original interaction | How to continue |
| - | - |
| Still active | Resume at the current step. If the sign-in page opens, let the user choose the account or sign-in method |
| Ended, with the option to [return an error](#resuming-authorization) | The user can choose to return the error to the integrating mini program |
| Cannot be resumed and no result can be returned | Account WeChat directs the user back to the integrating mini program to start a new sign-in request |

For example, a user starts sign-in from XAtom and chooses to
[link an identity to an existing account](#linking-a-wechat-account-with-assisted-authentication). After authenticating
with GitHub in the system browser, they open the XBuilder main mini program from WeChat's list of recently used mini
programs. As long as the original interaction and authentication result are still valid, the user can review the
accounts and confirm the link. Even if they need to restart authorization from XAtom, they do not need to link the
identity again.
