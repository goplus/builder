# XBuilder Account phone sign-in and OAuth Authorization Challenge

XBuilder Account lets users sign in with an SMS verification code. Multiple independent XBuilder accounts can share a
phone number. After verifying their phone number on the hosted sign-in page, users can choose an account to sign in to,
create an account, or link the number to an existing account. First-party apps approved for OAuth Authorization
Challenge can collect the phone number and verification code themselves and guide users through account selection or
creation.

This document defines the product and system boundaries for phone sign-in and OAuth Authorization Challenge. See
[XBuilder Account](account.md) for the account model,
[XBuilder Account hosted interaction](account-hosted-interaction.md) for account operations and user authorization, and
[XBuilder Account facades](account-facades.md) for sign-in entry points on each platform. See the
[technical design](../develop/account-phone-sign-in-and-authorization-challenge.md) for implementation details.

## Background and goals

Two children in the same family may share a parent's phone number but need separate XBuilder accounts to save their
work. SMS verification shows only that the user can currently receive messages at that number. It does not identify the
account the user wants to sign in to.

Some devices cannot open the hosted sign-in page. For example, on a device without a screen, a user can say the phone
number and verification code aloud and then say the display name of the account they want to use.

Goals include:

- Let users link one phone number to multiple accounts and choose which account to sign in to
- Support phone sign-in, account creation with a phone number, and linking a phone number to an existing account in
  Account Web and Account WeChat
- Let users link, change, and unlink a phone number on the account page in Account Web
- Let approved first-party apps request authorization through Authorization Challenge under the same user authorization
  and preauthorization rules as hosted sign-in
- Let authorized apps read the phone number linked to the current account or look up phone number associations

Non-goals include:

- Establishing a management relationship between accounts that share a phone number
- Allowing the same third-party identity to be linked to multiple XBuilder accounts
- Letting integrating apps manage sign-in methods or grant consent on the user's behalf
- Having Account manage product-specific profiles or sign-in state

## Phone numbers and accounts

Account verifies SMS codes directly and does not treat a phone number as a third-party identity.

Each XBuilder account can have at most one linked phone number. Within an Account deployment, a phone number can be
linked to at most three accounts across all apps and sign-in entry points. A valid binding counts toward the limit even
if the account is temporarily unavailable for sign-in.

Accounts that share a phone number have separate user IDs, profiles, third-party account bindings, and user grants. The
user ID is a stable identifier for the account. Users can change both their username and display name. Usernames must be
unique, but display names need not be.

A third-party identity can be linked to at most one XBuilder account. For example, Xiaoming and Xiaohong share a phone
number, and Xiaoming has also linked a GitHub account. After SMS verification, a user can sign in to either XBuilder
account. Signing in with Xiaoming's GitHub account gives access only to Xiaoming's XBuilder account.

Before a user confirms account creation with a phone number or links or changes a number on an existing account, the
hosted sign-in page or integrating app must explain the following:

- Anyone who can receive SMS verification codes at the number can sign in to any eligible account linked to it and prove
  control of that account
- Once the user verifies the phone number through Authorization Challenge, the integrating app can see the user ID,
  username, display name, and avatar of every eligible account
- Apps authorized to read this account's phone number can see the full number and when it was linked
- If the number is shared, an app authorized to look up [phone number associations](#phone-number-associations) for
  another account sharing that number can see this account's user ID

Disabling phone sign-in for a deployment leaves existing bindings in place. Users can no longer use SMS verification
codes to sign in, create an account, link or change a phone number, or prove account control. Users who meet the
[requirements for unlinking](#keeping-a-sign-in-method-available) can still prove account control by another method and
unlink the number.

## Phone number verification

Account sends a four-digit verification code to the phone number being verified. The message identifies the initiator
and the purpose of verification without disclosing account profiles or bindings stored by Account. Messages for sign-in,
linking, or changing a phone number must also explain that the linked number can be used to sign in and prove account
control.

Until the user verifies the number they entered, Account does not disclose whether it is linked to any accounts or
reveal their profiles. During sign-in, proof of account control, and confirmation of binding changes, Account returns
only masked numbers to the hosted sign-in page.

Verification codes are short-lived and valid for one use. Account limits how often it sends messages and how many times
verification can fail:

- If delivery fails, the message does not arrive, or the code expires, the user can request another code within the
  sending limits. Once Account accepts a resend request, the previous code becomes invalid. The failure count does not
  reset
- If the code is incorrect, the user can try again. Once the failure limit is reached, the current verification ends and
  the user must wait until the restriction lifts before starting over

A code and its verification result apply only to the current request, phone number, and purpose. Correcting the number
immediately invalidates the code and result for that round. When Account cancels the request or the request expires, all
its codes and verification results immediately become invalid.

## Available actions at sign-in

Verifying a phone number does not automatically sign the user in or create an account. When SMS verification succeeds,
Account lists only accounts linked to the number and available for sign-in. On resumption, the list includes only
accounts from the original list that remain available for sign-in and retain their original binding.

While the verification result is valid, the user can choose one of the following actions:

| Action | Condition |
| - | - |
| Sign in to an existing account | The list of eligible accounts is not empty |
| Create an account | Fewer than three accounts are linked to the number |
| Link the number to an existing account | Fewer than three accounts are linked to the number and the user is on the hosted sign-in page |

For example, if three accounts share a phone number and one is temporarily unavailable for sign-in, the user can choose
only between the other two. They cannot create another account with that number or link it to another account.

Even if only one account is eligible, the user must explicitly choose it. Choosing an account does not provide
additional authentication. To sign in to another account with the same number, the user must verify the number again.

An account created with a phone number must have a username and display name and uses the default avatar. Usernames
generated by Account must not contain the phone number or any value derived from it.

## Using a phone number on the hosted sign-in page

When an integrating app requests authorization, users can sign in with a phone number in Account Web or Account WeChat.
Only Account Web supports [local sign-in](account-facades.md#sign-in-entry-points) without OAuth authorization.

Users who are already signed in can choose "Continue" to use the current account or "Use another account" to sign in
with a phone number.

If the verified number has reached its binding limit and no account is eligible, the user can choose another sign-in
method or cancel sign-in.

Before the user confirms account creation or linking to an existing account, the sign-in page must identify the account
they will sign in to. If the operation will switch accounts, the page must also show the current account.

Verifying a phone number, returning to the list of sign-in methods, and canceling sign-in all leave the original sign-in
state unchanged. Returning to the list clears the linking target and proof of account control and invalidates the codes
and verification results for this sign-in. Canceling sign-in ends the interaction.

### Choosing an existing account

The sign-in page shows each eligible account's avatar, display name, and username. Users can distinguish accounts with
the same display name by username. Once the user chooses an account, Account
[rechecks the account and binding](#submitting-account-operations). If the checks pass, sign-in is complete. No password
or further confirmation is required.

### Creating an account

The sign-in page prefills the username suggested by Account. The display name follows changes to the username until the
user edits the display name. If the username is taken, the page retains the other inputs and asks the user to choose
another username.

The user reviews the username, display name, default avatar, and verified phone number. On confirmation, Account creates
the account, links the phone number, and signs the user in to the new account.

### Linking to an existing account

A user who chooses to link the number to an existing account must
[prove control of that account](#proving-account-control) using one of its existing sign-in methods. A signed-in user
can designate the current account as the target before authentication. Otherwise, Account determines the target from the
authentication result.

If the target account already has a different phone number, linking cannot continue. The user must sign in to that
account and [change the number](#linking-changing-and-unlinking-a-phone-number) on the account page in Account Web.

Before confirming, the user must review the target account and the number to link. To choose a different target, the
user must return to the [selection page](#available-actions-at-sign-in). Account then clears the previous target and
proof of account control but keeps the phone number verification result if it is still valid.

On confirmation, Account links the number to the target account or [keeps the existing binding](#binding-conflicts) and
signs the user in to that account.

### Sign-in sessions and user authorization

When a user signs in with a phone number on the hosted sign-in page, the account operation and
[session changes](account-hosted-interaction.md#account-session) take effect together. The following rules apply only to
the Account session in the current browser or app instance and do not affect other sessions:

- If the user is signed out, create a session for the target account
- If the user signs in to the current account, keep the session unless the operation adds a new phone number binding, in
  which case rotate the session
- If the user signs in to another account, revoke the original session and create one for the target account

When an integrating app requests authorization through hosted sign-in, the user must still choose an account or sign in
even if preauthorization covers the request. Account determines whether to
[ask for consent](account-hosted-interaction.md#authorization-confirmation) based on the app's
[effective permissions](account-hosted-interaction.md#effective-permissions) for the selected account. Denying or
canceling authorization does not undo completed account operations.

## Proving account control

To link, change, or unlink a phone number on an existing account or to link or unlink a third-party account, the user
must [authenticate again](account-hosted-interaction.md#proof-of-account-control) using an existing sign-in method for
the target account. The current session cannot substitute for this authentication. Verifying a new phone number does not
prove control of the target account either.

Proving account control does not create an account, establish a binding, change the sign-in state, or replace the phone
number or third-party identity being linked.

Users can authenticate again with a linked phone number or third-party account available for sign-in, or with an
admin-managed password. When the user chooses a phone number, Account sends a new code for this operation:

- If the target is known, Account sends the code only to the number linked to that account and offers no other accounts
  to choose from
- If the target is unknown, the user verifies a phone number and chooses a target from the eligible accounts linked to
  it. Account [rechecks the account and binding](#submitting-account-operations) and issues proof only for the selected
  account. If no account is eligible, authentication fails and the user can try another sign-in method

For example, a user signing in with an unbound WeChat account chooses to link it to an existing XBuilder account. After
verifying the phone number and choosing the target account, the user must still review the WeChat account and the target
XBuilder account and confirm linking before signing in to the target account.

When a user proves account control through [assisted authentication](account-facades.md#assisted-authentication), the
initiating facade identifies the third-party account used for authentication on the page for entering a new phone number
and on the confirmation pages for linking, changing, or unlinking.

[Proof of account control](account-hosted-interaction.md#proof-scope-and-invalidation) applies only to the current
operation and target account and can be used only once. Removing or replacing a phone number binding invalidates proof
based on that binding. Linking the same number again does not restore the proof. Disabling phone sign-in invalidates all
proof obtained through phone numbers.

Once the proof becomes invalid, the user must prove control of the original target account again to continue operating
on it. Starting authentication again invalidates the previous attempt and its result without changing an established
target. Unless the user corrects the number to link, its verification result remains usable until it expires.

## Managing sign-in methods

On the account page in Account Web, users can manage sign-in methods only for the current account. The page shows the
full phone number and third-party accounts linked to the current account, but not other accounts that share the number.

### Linking, changing, and unlinking a phone number

After starting an operation on the account page, the user must first [prove account control](#proving-account-control)
and then review the current account and the proposed change:

| Operation | Before confirmation | After confirmation |
| - | - | - |
| Link a phone number | Verify and review the new number | Link the new number |
| Change the phone number | Verify the new number and review both numbers | Replace the original number with the new one |
| Unlink the phone number | Review the number to unlink and the sign-in methods to keep | Unlink the number from the current account |

Changing or unlinking a phone number affects only the current account's binding. After the operation succeeds, the
original number can no longer be used to sign in to that account or prove control of it. If a change fails, the original
binding remains intact.

Account rotates the current session when adding a phone number binding or changing the number. It keeps the session when
reusing an existing binding or unlinking the number. These operations do not revoke other Account sessions, user grants,
or sessions managed by integrating apps. Other valid Account Web sessions can still see the updated binding. See
[Effects of binding changes on authorization codes and tokens](#effects-of-binding-changes-on-authorization-codes-and-tokens)
for how Account handles those credentials.

### Keeping a sign-in method available

After unlinking a phone number or third-party account, the user must retain at least one phone number or third-party
account available for sign-in. A binding counts if it is valid and the deployment enables the corresponding sign-in
method, regardless of whether the current page can start authentication. Multiple accounts from the same provider count
separately. Admin-managed passwords and existing sessions do not count.

For example, a user has linked only a phone number and a WeChat account. If both are available for sign-in, the user can
unlink either one. If the deployment disables WeChat sign-in, the user can unlink the WeChat account but not the phone
number.

Account checks whether unlinking is allowed when the user starts the operation and again after the user proves account
control. If both checks pass, the confirmation page lists the phone number and third-party accounts, indicates which
binding will be removed and which will remain, and shows which methods are still available for sign-in. On confirmation,
Account [rechecks the conditions and the bindings to keep](#binding-conflicts).

## OAuth Authorization Challenge

Authorization Challenge is a way to interact with the authorization server in the OAuth authorization code flow. See the
[OAuth 2.0 for First-Party Applications draft](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5).
The integrating app interacts with the user. Account validates user input, determines the available actions, and issues
authorization codes.

| Interaction | Phone number verification and account selection | Account session | Authorization result |
| - | - | - | - |
| [Hosted sign-in](account-facades.md#user-authorization) | The user interacts with Account Web or Account WeChat. The integrating app does not receive the phone number or verification code entered by the user or the list of eligible accounts | Managed by the current facade | Returned through the validated callback URL |
| Authorization Challenge | The integrating app collects the phone number and verification code and presents the eligible accounts | No session is used, created, or changed | Returned directly to the requesting OAuth client |

Authorization Challenge supports SMS verification only for signing in to an existing account or creating an account. It
does not support proving account control or managing sign-in methods. To link a phone number to an existing account,
users can link it in Account Web first and then restart sign-in.

### Eligibility and scopes

The integrating app and XBuilder Account must be controlled by the same entity. Users must be able to recognize the
relationship between the two. Before approving access, an account administrator must check which apps and services
actually collect and process user input. The integrating app must not make this capability available to other vendors'
apps.

Authorization Challenge is disabled by default. An account administrator enables it separately for each OAuth client.
Only [confidential clients](account-app-integration.md#oauth-clients) that support the authorization code flow are
eligible. The integrating app's backend authenticates to Account and must not expose the client secret to the frontend
or device.

OAuth clients that use only Authorization Challenge register neither an application type nor callback URLs. To also
request authorization through hosted sign-in, the integrating app must register the application type and callback URLs
when creating the OAuth client, following the [rules for the platform](account-facades.md#sign-in-entry-points).

Authorization Challenge supports the same delegated scopes as hosted sign-in. Enabling it grants no permissions to the
app. Preauthorizing an app does not automatically enable Authorization Challenge for its OAuth clients.

### Authorization flow

The integrating app must associate user input and the authorization result with the request and the app instance that
started sign-in. At each step, Account checks the OAuth client's identity and eligibility and accepts only actions
allowed at that step.

1. The integrating app tells the user which product they are signing in to with their XBuilder account and includes the
   phone number supplied by the user in the authorization request to Account.
2. Account checks the app and requested scopes and sends a verification code. The user submits the code through the
   integrating app.
3. After verification, the integrating app uses the [available actions](#available-actions-at-sign-in) returned by
   Account to guide the user through account selection or creation. The request ends if no account is eligible and
   account creation is unavailable.
4. The integrating app submits the user's choice. Account rechecks the selected account or creates an account with the
   profile the user confirmed and links the number to it.
5. Account decides whether to issue an authorization code based on
   [user grants and preauthorization](#user-authorization).

When starting an authorization request, the integrating app can provide a short account display hint, such as
"Xiaoming", alongside the phone number to help the user recognize the request. The SMS message identifies the app as the
source of the hint. Account reuses the hint when resending the code. Account does not verify that the hint corresponds
to an account or use it to filter, select, or create accounts.

### Choosing an existing account

The integrating app can display or read out the display names of eligible accounts. It can also match user IDs to
existing product profiles to help the user recognize an account. If names are identical or sound alike, the app can ask
the user to distinguish accounts by username. If the target is unclear, the app must ask the user to clarify and must
not select or create an account on their behalf.

When providing a phone number to the integrating app, the user can also specify the username to sign in with. If the
first list the app receives includes a matching username, the app can submit that choice directly. The account display
hint in the message cannot substitute for the user's choice. Nor can the app identify the target solely by a display
name the user gave in advance. Even if only one eligible account matches, another account with the same name may be
temporarily unavailable for sign-in.

### Creating an account

The user can specify a username and display name. If the user omits the username, Account assigns one. The display name
defaults to the username at creation. New accounts use the default avatar.

The integrating app must explain these defaults and the [effects of linking a phone number](#phone-numbers-and-accounts)
and let the user review or correct the profile. The app can submit the creation request only after the user confirms
both account creation and linking the number.

If the username is invalid or taken, the user can choose another or let Account assign one. If the display name is
invalid, the user can correct it or use the default. The integrating app must obtain confirmation again before
resubmitting.

### User authorization

Selecting or creating an account does not imply consent. Preauthorization is configured per app. Account records user
grants per account and app. Both apply across all OAuth clients of the same app. Before issuing an authorization code,
Account checks the integrating app's [effective permissions](account-hosted-interaction.md#effective-permissions) for
the selected account.

If the effective permissions cover the request, Account issues an authorization code directly without expanding the user
grant. If Account issues the code based on preauthorization alone and no grant record exists, it also creates a
revocable grant record with an empty set of user-approved scopes.

If effective permissions are insufficient, Account tells the integrating app that user consent is required and ends the
request without issuing a code. Any account and phone number binding created during the request remain valid. If the
user revoked the grant, they must approve access again even if preauthorization covers the request.

Users can grant consent only through hosted sign-in. The integrating app can start a separate authorization request
using an OAuth client registered with the appropriate application type and callback URLs. The user must choose an
account or sign in on the new request. The previous verification result and account selection cannot carry over. If no
eligible client is available, the app must tell the user that sign-in cannot be completed.

For example, a user creates an account on a device without a screen, but the integrating app has no preauthorized
scopes. The user can sign in to the new account in the same app's mini program, grant consent there, and then restart
sign-in on the device. The device cannot use the authorization code or tokens obtained by the mini program.

### Redeeming an authorization code

Each authorization request can yield at most one authorization code. Only the requesting OAuth client can redeem it, and
only once. Both flows use PKCE with S256. Account validates the token request according to how the code was issued:

- For hosted sign-in, the redirect URI used to redeem the code must exactly match the full URI in the original
  authorization request
- For Authorization Challenge, neither the authorization request nor the token request may include a redirect URI

After obtaining a code through Authorization Challenge, the integrating app's backend authenticates to Account and
exchanges the code for tokens. With the `account:user:read` scope, the backend can use the user access token to read the
selected account's profile, match the user ID to a product profile, and establish product sign-in state. The user ID is
not a sign-in credential.

### Disabling Authorization Challenge

When an account administrator disables Authorization Challenge for an OAuth client, the client's pending requests and
unredeemed authorization codes from that flow immediately become invalid. Re-enabling it does not restore them. This
change does not affect authorization through hosted sign-in, existing user grants, or issued tokens.

Disabling an app or OAuth client or revoking a user grant follows the
[corresponding revocation rules](account-app-integration.md#credentials-authorization-and-lifecycle).

## Reading phone numbers and looking up phone number associations

An integrating app uses a user access token to read the current account's phone number or look up phone number
associations. The following two scopes and `account:user:read` for reading the user's own profile are independent and
can be requested separately or together. The app cannot perform either query on its own behalf.

| Delegated scope | Data available |
| - | - |
| `account:phone-number:read` | The full phone number linked to the current account and the time it was linked |
| `account:phone-number-association:read` | User IDs of other accounts sharing the number |

Both queries use the bindings in effect at query time. Neither requires the user to have signed in with a phone number.
Disabling phone sign-in does not affect either query.

### Phone number associations

The other accounts need not have used or authorized the app. An account temporarily unavailable for sign-in is not on
the [list of eligible accounts](#available-actions-at-sign-in) but still appears in the query results. The integrating
app can match the returned user IDs to existing product profiles. This scope does not let the app sign in to other
accounts or read their profiles.

### Effects of binding changes on authorization codes and tokens

When a user links, changes, or unlinks a phone number on the current account, Account checks that account's unredeemed
authorization codes, user access tokens, and refresh tokens across all apps. It invalidates only credentials that
include either the phone number read scope or the phone number association scope. Reusing an existing binding leaves
credentials unchanged. Linking or unlinking the number on another account changes only the association results, not the
current account's credentials.

Invalidating credentials does not affect app preauthorization or user grants. To continue querying, the integrating app
must start a new authorization request. Whether the user needs to grant consent still depends on
[effective permissions](account-hosted-interaction.md#effective-permissions).

## Conflicts and interruptions

### Submitting account operations

Before an operation takes effect, Account rechecks the relevant accounts and bindings and verifies that the required
phone number verification results and proof of account control are still valid. Account creation and the initial binding
take effect together.

Repeated submissions of the same operation do not create duplicate accounts or bindings. At most one
[account operation](#available-actions-at-sign-in) takes effect during a single phone sign-in, even if the user submits
different operations.

When signing in or proving account control with a phone number, the user must verify the number again before choosing an
account if the selected account is no longer available for sign-in or the original binding has been removed or replaced.
Account cannot automatically switch to another account.

When the user submits an operation in Account Web or Account WeChat, Account must also check that the current
[sign-in state](account-hosted-interaction.md#concurrency-and-invalidation) matches the state recorded for the
interaction. If the original session has been replaced, the interaction cannot continue even if the new session belongs
to the same account.

### Binding conflicts

When creating an account or linking or changing a phone number, Account checks the total number of bindings at the time
the operation takes effect. If the number to link has reached the limit, Account does not add a binding, create an
account, or remove the original binding.

For example, if a phone number is linked to two accounts and two users try to create accounts with it at the same time,
at most one creation can succeed.

Linking a number to an existing account fails if the target account already has a different number. If another request
has already linked the same number to the target account, Account reuses that binding even if the number has reached the
limit. When the user confirms linking on the sign-in page, Account must still
[handle the current session](#sign-in-sessions-and-user-authorization) according to the target account.

Changing or unlinking a number fails if the original binding the user reviewed is no longer valid.

When unlinking a phone number or third-party account, Account must recheck each binding that will remain and its
availability for sign-in. Account rejects the operation if it would leave no available sign-in method. If unlinking is
still allowed but the remaining bindings or their availability have changed, the user must review and confirm again. The
user need not authenticate again if the proof of account control is still valid.

### Interrupted sign-in and authorization

If the request for the list of eligible accounts is interrupted after SMS verification, the user can continue while the
original request and verification result remain valid. If the request cannot be resumed, the user must verify the number
again.

An interruption during authorization or product sign-in does not undo successful account creation or linking. The next
time the user verifies the number, they can select that account without creating it or linking the number again.

If Account issues a new session credential but Account Web or Account WeChat fails to receive or save it, the user must
sign in again.

When a user cancels sign-in, restarts sign-in, or signs out of the integrating app, the app must immediately stop
accepting results from the original request. With Authorization Challenge, the app must also ask Account to cancel any
pending authorization request. If the initial response never arrives, the app cannot identify the request to cancel and
the request expires on its own.

If the integrating app does not receive an issued authorization code or cannot confirm the outcome of redemption, it
follows the [rules for handling interruptions](account-hosted-interaction.md#interruption-handling-in-integrating-apps)
and does not reuse the code.

When saving the sign-in result, the integrating app must check that the sign-in request is still valid. If the request
has been canceled or superseded or has expired, the app must revoke the tokens obtained from the exchange and must not
use them to establish or replace product sign-in state.

## API boundaries

The requests, responses, and errors for each endpoint should be defined in [`docs/openapi.yaml`](../openapi.yaml).

Account returns the list of eligible accounts only after SMS verification succeeds. Each entry includes the user ID,
username, display name, and avatar. Sign-in and proof of account control use separate lists.

Once the user chooses an account from the list, the hosted sign-in page or the integrating app using Authorization
Challenge must submit that account's user ID. Account accepts only user IDs returned in the current verification round
for this request.

### Hosted sign-in

Account Web and Account WeChat use the [interaction APIs](account-hosted-interaction.md#account-web) for phone sign-in
and [proof of account control](#proving-account-control). Linking a phone number to an existing account during sign-in
does not require a prior Account session.

| Endpoint | Responsibility |
| - | - |
| `POST /account/interactions` | Create or resume an OAuth authorization interaction. Account Web can also start local sign-in or an interaction to link, change, or unlink a number from the account page |
| `GET /account/interactions/{handle}` | Read interaction progress, allowed actions, and the information required for the current step |
| `POST /account/interactions/{handle}/actions` | Send, resend, or verify SMS codes and handle account selection, account creation, and changes to phone number bindings |
| `GET /account/authentication-attempts/{reference}` | Tell the [assisting facade](account-facades.md#assisted-authentication) why proof of account control is required without returning the phone number or eligible account profiles |

When querying bindings or starting a change on the account page, Account Web must use the same Account session it used
to load the profile. Account determines whether unlinking is allowed based on the
[sign-in methods that will remain](#keeping-a-sign-in-method-available).

| Endpoint | Responsibility |
| - | - |
| `GET /account/user/phone-number` | Return whether phone sign-in is enabled for the deployment. If a number is linked, return the binding reference, full number, time of linking, and whether the number can be unlinked |
| `GET /account/user/identities` | Accept only an Account session and list the third-party accounts linked to the current account, indicating whether each can be unlinked |

For unlinking confirmation, Account Web shows the sign-in methods to remove and retain and their availability based on a
single interaction state response, not the results of the two queries above.

### Integrating apps

Integrating apps do not call the interaction APIs for hosted sign-in. When requesting authorization through
[hosted sign-in](account-facades.md#user-authorization), the integrating app first pushes the authorization request to
`POST /account/oauth/par`.

With Authorization Challenge, the integrating app's backend starts or continues the authorization request through
`POST /account/oauth/authorize-challenge`. It must authenticate to Account as the same OAuth client on every call. The
initial request must specify SMS sign-in and include the authorization parameters and phone number. Only the initial
request can include the account display hint `account_display_hint`.

When user input is required, the `insufficient_authorization` response includes `auth_session` and the current `step`.
The integrating app's backend includes `auth_session` in subsequent calls to the same endpoint to read progress, resend
the code, submit user input, or cancel the request. An `auth_session` does not mean that the user has signed in. A new
authorization request cannot reuse a previous verification result or account selection.

After phone number verification, Account returns the list of eligible accounts in `accounts` and indicates whether
account creation is available in `can_create_account`. If no account is eligible and creation is unavailable, Account
ends the request without returning a list. The app must not infer whether creation is available from the length of the
list. Both the username and display name are optional when submitting a creation request.

On success, Account returns the authorization code directly. If [user consent](#user-authorization) is required, Account
returns `consent_required` and ends the request. The integrating app can only start a separate request through hosted
sign-in. It cannot submit a consent decision on the user's behalf.

Both flows use the following endpoints to redeem the authorization code and read the data the app is authorized to
access:

| Endpoint | Responsibility |
| - | - |
| `POST /account/oauth/token` | Exchange an authorization code for tokens. Account verifies the original OAuth client and PKCE verifier and validates the redirect URI according to [how the code was issued](#redeeming-an-authorization-code) |
| `GET /account/user` | Read the user's own profile, including the user ID but not the phone number. The user access token must include `account:user:read` |
| `GET /account/user/phone-number` | Return only the full phone number linked to the current account and when it was linked, or `binding: null` if no number is linked. The user access token must include `account:phone-number:read` |
| `GET /account/user/phone-number/associations` | Look up [phone number associations](#phone-number-associations). Return an empty list if the current account has no linked number or no other accounts share it. The user access token must include `account:phone-number-association:read` |

### Admin console

The [admin endpoints](account-app-integration.md#account-admin-endpoints) require the `accountAdmin` permission.
Administrators can add the scopes for reading phone numbers and looking up phone number associations independently to an
app's [preauthorized scopes](account-hosted-interaction.md#effective-permissions).

`authorizationChallengeEnabled` indicates whether an OAuth client can use Authorization Challenge. When creating or
updating a client, Account validates the client type, grant types, application type, and callback URLs against the
[eligibility requirements](#eligibility-and-scopes).

| Endpoint | Responsibility |
| - | - |
| `GET /admin/account/apps/{appID}/oauth-clients` | List the app's OAuth clients and indicate whether Authorization Challenge is enabled for each |
| `POST /admin/account/apps/{appID}/oauth-clients` | Register an OAuth client. Authorization Challenge is disabled by default if `authorizationChallengeEnabled` is omitted |
| `GET /admin/account/apps/{appID}/oauth-clients/{oauthClientID}` | Read the client's registration details, including whether Authorization Challenge is enabled |
| `PATCH /admin/account/apps/{appID}/oauth-clients/{oauthClientID}` | Enable or [disable Authorization Challenge](#disabling-authorization-challenge). Omitting `authorizationChallengeEnabled` leaves the setting unchanged |

## Data protection and auditing

The integrating app may use the phone number and verification code collected through Authorization Challenge only for
the current authorization request. It must not store or echo the code. The list of eligible accounts is only for the
current account selection. To use a phone number or phone number associations in the product, the app must
[query them separately](#reading-phone-numbers-and-looking-up-phone-number-associations) with the appropriate scopes. It
must not share this information with unrelated systems.

Neither Account nor the integrating app may write full phone numbers, verification codes, account display hints, user
input containing these values, lists of eligible accounts, or lists of phone number associations to logs, audit records,
monitoring systems, or analytics systems.

Account follows the [audit rules](account-hosted-interaction.md#audit-and-security-events) to record account creation
with a phone number, linking, changing, or unlinking a phone number on an existing account, and authorization through
Authorization Challenge. Audit records must distinguish the purpose, target account, and outcome of each operation. When
an integrating app is involved, Account records the app and OAuth client.

When an integrating app reads a phone number or looks up phone number associations, Account follows the
[data access audit rules](account-app-integration.md#security-boundary) and records the account identified by the user
access token as the target of the query.
