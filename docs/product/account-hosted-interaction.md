# XBuilder Account hosted interaction

An XBuilder Account hosted interaction lets a user sign in, confirm authorization, or manage linked third-party accounts
in Account Web. When signing in with an unbound third-party identity, the user can create an account or link the
identity to an existing account. Integrating apps request user authorization through OAuth and do not participate in
account operations.

This document defines the product and system boundaries for XBuilder Account hosted interaction. See
[XBuilder Account](account.md) for the account model, [app registration and integration](account-app-integration.md) for
the relationships between first-party apps, OAuth clients, and user grants, and the
[technical design](../develop/account-hosted-interaction.md) for implementation details.

## Background and goals

A user signing in with a particular third-party identity for the first time may already have an XBuilder account.
Account cannot tell whether two third-party identities belong to the same person based on email addresses, usernames,
display names, or avatars alone.

For example, a user who previously signed in with WeChat now signs in with an unbound GitHub identity. If Account
automatically creates an account, the user ends up with two separate accounts. To keep using the original account, the
user can first prove control of it through WeChat and then confirm linking the GitHub identity.

Goals include:

- Ask users signing in with a bound third-party identity to confirm which XBuilder account to use
- Let users signing in with an unbound third-party identity choose whether to create an account or link the identity to
  an existing account
- Have users confirm their username and initial profile before account creation
- Require users to prove control of an existing account and confirm the link before binding an identity to that account
- Let users view and manage linked third-party accounts in Account Web
- Keep account operations separate from user authorization and ask for consent only when effective permissions are
  insufficient
- Prevent page refreshes, back navigation, and retries from repeating committed operations

Non-goals include:

- Merging existing accounts or transferring their projects, grants, or other product resources
- Using third-party profile data to find or suggest existing accounts or to link an identity to one automatically
- Transferring a third-party identity from another account to the current one
- Letting regular users register with a username and password or set or reset their own passwords
- Continuously syncing third-party profile data to account profiles
- Letting integrating apps manage links to third-party accounts or customize account interactions

## Core concepts

An interaction corresponds to one OAuth authorization request or one local account operation. It can include multiple
third-party authentication attempts, each with a specific purpose.

Users choose a sign-in method, such as WeChat or a password. If they choose WeChat, they authenticate with a particular
WeChat account. Account uses the third-party identity returned by WeChat to look up the corresponding XBuilder account.

| Concept | Meaning |
| - | - |
| Third-party identity | An identity defined by the identity provider, subject namespace, and stable subject identifier |
| Bound identity | A third-party identity with a valid binding to an account, including a binding found through a supported legacy mapping |
| Unbound identity | A verified third-party identity for which no valid binding was found |
| Pending identity | A third-party identity authenticated during the interaction for sign-in, account creation, or linking |
| Third-party authentication attempt | An attempt to authenticate with a third-party provider to sign in, link a third-party account, or verify account control |
| Proof of account control | Short-lived proof the backend issues for a specific operation after the user authenticates with an existing sign-in method of the target account |

Interactions use the following account resources:

| Resource | Meaning |
| - | - |
| `user` | Account principal, referenced by stable `user.id` |
| `user_identity` | A binding between an XBuilder account and a third-party identity |
| `user_identity_source` | The app-specific identifier, display data, and verification time obtained when verifying an identity through a particular third-party app |
| `user_session` | The user's sign-in session in Account Web, referred to as the Account session |
| `app_grant` | A user grant for an account and an app, including its scope and revocation status |

Identity bindings, sessions, user OAuth tokens, and user-owned product resources reference `user.id`, not the mutable
username. Third-party usernames, display names, avatars, and email addresses do not participate in identity matching.

The same third-party identity can be verified through different third-party apps, resulting in multiple source records.
These records belong to the same binding and cannot be linked to different accounts. The identity provider assigns the
third-party app identifier. It is unrelated to the OAuth client identifier registered with Account for the integrating
app.

## System boundary

| Party | Responsibility |
| - | - |
| Integrating app | Initiate OAuth authorization, validate the callback, exchange the authorization code for tokens, and manage its own sign-in state and application pages |
| Account Web | Show the account, identity, and authorization details needed for the current step, collect input, and guide users through authentication and confirmation |
| Account backend | Verify passwords or third-party authentication results, resolve identity ownership, manage interaction progress and sessions, perform account operations, and issue authorization codes and tokens based on the request and the effective permissions |
| Third-party identity provider | Authenticate the user's third-party identity and return the result to Account |

Integrating apps do not collect passwords or third-party credentials used to sign in to XBuilder accounts. They never
hold Account sessions, interaction handles, or proofs of account control. Account Web does not receive the integrating
app's PKCE verifier or client secret.

The source and purpose of an interaction are fixed at creation:

| Source | Purpose | Return destination |
| - | - | - |
| An integrating app initiates OAuth authorization | Choose an account or sign in and, if prompted, decide whether to authorize the app | The app's redirect URI validated for this request |
| A user signs in directly through Account Web | View the account profile and linked third-party accounts | Account Web home page |
| A signed-in user starts an operation on the account page | Link a third-party account to the current XBuilder account or unlink one | The list of linked accounts in Account Web |

Signing in directly through Account Web and managing linked accounts are local operations. No integrating app or OAuth
client is involved, and Account issues no authorization code. The browser cannot specify a return destination.

During sign-in, the user can link an unbound identity to an existing account. On the account page, the user can link or
unlink third-party accounts only for the current XBuilder account. Integrating apps cannot specify a target account or
request that an identity be linked.

## Sign-in and account selection

When users visit Account Web directly or sign in from XBuilder, the page uses XBuilder branding. For other integrating
apps, the page highlights the app's icon and name and retains the "XBuilder Account" label. For example, users coming
from XAtom see the heading "Sign in to XAtom".

The OAuth request's `ui_locales` and the language the user selects on the sign-in page affect only the interface.
Neither changes the account's `preferredLanguage`.

For signed-out users, Account Web shows the sign-in methods available in the current browser. For signed-in users, it
first shows the current account's avatar, display name, and username. They can choose "Continue" or select "Use another
account" to open the list of sign-in methods.

Choosing another sign-in method or starting authentication does not end the current session. Even if the effective
permissions cover the request, Account never issues an authorization code based on an existing session alone.

| User choice or authentication result | Next action |
| - | - |
| The user chooses the current account | Continue with the current session |
| The third-party identity is bound to an account | Ask the user to confirm sign-in to that account |
| The third-party identity is unbound | Let the user create an account, link the identity to an existing account, or cancel |
| The user authenticates successfully with a username and an admin-managed password | Use the account identified by the username without another account selection |

The backend verifies admin-managed passwords directly without creating a third-party authentication attempt. On success,
it signs the user in or issues proof of account control according to the current step. On failure, the original session
and pending identity remain unchanged.

### Bound identities

When choosing a sign-in method, users may not know which XBuilder account they will sign in to. The identity provider
may reuse their session on its platform without asking them to choose a third-party account.

The Account Web confirmation page uses "Sign in with this account?" as its heading. It shows the target XBuilder
account's avatar, display name, and username, not the previous account. When users authenticate directly in the current
browser, the page omits the third-party identity. Whether the user is signed out, signed in to that account, or signed
in to a different account, sign-in takes effect only when they choose "Confirm sign-in". They do not need to
authenticate again.

"Choose another sign-in method" discards the authentication result and returns to the list of sign-in methods. "Cancel
sign-in" ends the interaction. Neither action changes the existing sign-in state or identity bindings.

### Unbound identities

When signing in with an unbound third-party identity, the user must explicitly choose to create an account or link the
identity to an existing one before continuing, regardless of how complete the third-party profile is or whether an
Account session exists. Account Web can show the creation form and the option to link the identity to an existing
account on the same page. Filling in the form does not constitute consent to create an account.

After choosing to link the identity to an existing account, a signed-in user can select the current account as the
target or authenticate to determine the target. If the operation will switch accounts, Account Web shows which account
the user will sign in to before asking for confirmation.

Before the user confirms account creation or linking, the backend does not create an account, identity binding, or
source record. It does not create or replace a session or use a candidate account for OAuth authorization. Successful
creation or linking signs the user in to that account without a separate sign-in confirmation.

## Account creation and initial profile

Account Web suggests initial values based on the third-party profile. The user confirms the username, display name, and
avatar before submitting the account creation request.

| Field | Behavior |
| - | - |
| `username` | Required and editable. Suggest the third-party username if it is valid and available. Otherwise, the backend generates a suggestion |
| `displayName` | Required and editable. Suggest a valid third-party display name first, then a valid third-party username. If neither is available, keep the display name in sync with the new username until the user edits the display name |
| `avatar` | Use the default avatar if the provider supplies none. Otherwise, let the user choose between the third-party avatar and the default avatar. If the third-party avatar preview fails to load, the user can retry or use the default |

Each field follows the existing account profile format rules. A username generated by the backend must not contain the
stable subject identifier or any value derived from it that could link the username to the identity.

Account Web can check username availability before submission. The check neither reserves the username nor reveals
information about its owner. Usernames are case-insensitive. The uniqueness constraint at account creation is
authoritative.

On a username conflict, Account Web preserves the other inputs and asks the user to choose another username. It does not
substitute another username automatically. If another request has already bound the pending identity, the interaction
becomes invalid. Account cannot use that binding to sign the user in as part of this interaction.

Account Web previews third-party avatars through the backend rather than loading provider URLs directly. Account retains
the third-party image as the account avatar only after the user selects it and account creation succeeds.

When creating an account, the backend saves the profile, initial identity binding, and source record for this
verification together. When linking an identity to an existing account or signing in with a bound identity, the backend
records the source data from this verification without overwriting the account profile. Users can still change their
display name and avatar through the Account API after registration.

## Linking an identity to an existing account

To link a third-party identity to an existing account, the user must first authenticate with that identity, then prove
control of the target account, and finally confirm the link.

| Linking scenario | Target account |
| - | - |
| The user chooses the current account | The backend sets the current account as the target before verification. If authentication identifies a different account, verification fails and the target stays the same |
| The user is signed out or chooses to authenticate to select an account | The account the user authenticates to becomes the target. For a signed-in user, this can be the current account or a different one |

Repeating verification cannot change the target account. To change the target during sign-in, the user must return to
the choice between creating an account and linking the identity to an existing account.

On the confirmation page, Account Web shows the third-party account to link and the target XBuilder account separately.
It shows the provider name and necessary display data for the third-party account and the username, display name, and
avatar for the XBuilder account. Successful authentication does not imply consent to link the accounts.

After the user confirms, the backend rechecks the target account, pending identity, and proof of account control:

- If the identity is still unbound, create the binding and save the source record for this verification
- If another request has linked the identity to the same account, reuse the binding without recording another audit
  event for creating it
- If the identity is bound to another account, invalidate the interaction without transferring the binding or merging
  accounts

During sign-in, even when reusing a binding, the backend must create, keep, or switch the session according to the
user's choice of account.

For example, a user signed in to account A chooses to link a GitHub identity to account B. If the user completes the
same link on another device first, the backend does not need to link it again. It must still switch the current browser
from A to B after the user confirms.

## Managing linked accounts

Users visiting Account Web directly must sign in to view their profile and linked third-party accounts. They can manage
bindings only for the current XBuilder account. Integrating apps cannot use user or app-only access tokens to view or
manage these bindings.

The account profile and list of linked accounts must come from the same session. If the session changes before the
page loads the list or the user starts linking or unlinking an account, Account Web reloads the profile and list and
lets the user choose what to do next.

### Viewing linked accounts

"Linked accounts" lists one third-party account per valid identity binding. Users can link multiple accounts from the
same provider, such as two WeChat accounts, to one XBuilder account. An identity with multiple source records appears
only once. The list excludes admin-managed passwords, which users cannot add or remove themselves.

Disabling an identity provider does not automatically unlink any accounts. Account Web continues to list the linked
accounts and marks the provider as disabled.

Each entry shows the provider name, the display name and avatar from the latest source record, and the binding time. The
provider name and binding time help distinguish accounts with identical display names or incomplete profiles. Account
Web previews avatars as it does during account creation.

### Linking a third-party account

Users with only an admin-managed password can also link a third-party account. When the user chooses "Link an account"
on the account page, the backend records the current XBuilder account and Account session before starting third-party
authentication. That XBuilder account remains the target throughout the operation.

| Authentication result | Next action |
| - | - |
| The third-party account is not linked | Have the user prove control of the current XBuilder account and then confirm the link |
| The third-party account is already linked to the current XBuilder account | Tell the user the account is already linked and end the interaction without creating another binding or rotating the session |
| The third-party account is linked to another XBuilder account | Tell the user the third-party account is already linked and ask them to choose another one without showing the other XBuilder account's details |

If users cancel authentication or encounter a recoverable error, they can retry, choose another provider, or abandon the
linking attempt. The original session and existing bindings remain unchanged.

### Unlinking a third-party account

After a user unlinks a third-party account, at least one other linked account must remain available for sign-in. A valid
binding counts if the provider is enabled in the current deployment, even if the user cannot sign in through that
provider in the current browser. Multiple accounts from the same provider count separately. Admin-managed passwords,
Account sessions, and identity source records do not count.

For example, a user has linked one WeChat account and one GitHub account. If the deployment disables GitHub sign-in, the
user can unlink the GitHub account but not the WeChat account, even if they have a password.

To prove account control, the user can use an admin-managed password or any linked third-party account still available
for sign-in, including the account they intend to unlink.

1. The user chooses "Unlink" next to a third-party account. The backend verifies that the binding belongs to the current
   XBuilder account and that another linked account will remain available for sign-in. It then records the target
   account, selected binding, and Account session used to start the operation.
2. The user proves control of the current XBuilder account. The backend rechecks the unlinking requirements. If they
   still hold, it records the remaining bindings and their providers' enabled status. Account Web shows which
   third-party account will be unlinked, which will remain linked, and which will still be available for sign-in.
3. When the user chooses "Unlink account", the backend verifies that the current session matches the one used to start
   the operation and performs the checks below in order. If they pass, it deletes the selected binding and its source
   records, completes the interaction, and records the unlinking event.

| Check result | Handling |
| - | - |
| The selected binding is invalid or no longer belongs to the current account, or unlinking would leave no third-party account available for sign-in | Invalidate the interaction and stop unlinking |
| The proof of account control is no longer valid | Require the user to prove account control again and then confirm unlinking |
| The remaining bindings or their providers' enabled status have changed | The backend updates the list. The user reviews it and confirms again without repeating authentication |

The backend must check each remaining binding and its availability, even if the count has not changed. Changes to
display names, avatars, or other display data do not affect confirmation.

The backend must prevent other binding changes for the same account between the final checks and unlinking, including
administrative operations and normalization of legacy bindings.

If a user submits two concurrent requests to unlink accounts, at most one can succeed when both target the same binding
or each targets one of the last two third-party accounts available for sign-in. Administrators can still unlink all
third-party accounts from an XBuilder account.

After unlinking, the user can no longer use that identity to sign in to the original account or prove control of it. The
next time the user signs in with that identity, Account treats it as unbound unless it has been linked again. Source
records and legacy mappings cannot restore a removed binding.

Sessions and grants belong to the account, not the third-party identity used to sign in. Unlinking does not rotate or
revoke any Account session, revoke existing grants or issued tokens, or affect the integrating app's sign-in state.

## Proof of account control

Linking or unlinking a third-party account for an existing XBuilder account requires
[fresh authentication for that operation](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#require-re-authentication-for-sensitive-features).
Even immediately after sign-in, the Account session cannot substitute for proof of account control. Creating the initial
binding for a new account does not require separate proof.

### Authentication methods

Users can prove control of the target account with a bound third-party identity or an admin-managed password.

For third-party authentication, the backend must start a new attempt with an enabled provider within the same
interaction and verify the result of that attempt. Neither the identity being linked nor any other unbound identity can
prove control of an existing account. Users can use another bound identity from the same provider.

Account can request reauthentication or account selection when the provider supports it. For example, in
[OpenID Connect](https://openid.net/specs/openid-connect-core-1_0.html#AuthRequest), `prompt=login` requests
reauthentication, while `prompt=select_account` requests only account selection. A provider may reuse its own session,
so the user may not need to enter credentials again. Account selection alone does not establish proof of account
control.

For password verification, the user submits only the password if the target account is already known. The backend
verifies the password against that account. If the target account is not yet known, the user must submit both the
username and the password.

When verifying account control, the backend only looks up existing accounts. It does not replace the pending identity,
switch sessions, or complete OAuth authorization. If it cannot find an existing account, verification fails. The backend
neither creates an account for the identity used for verification nor links that identity to an account. The user can
try another existing sign-in method. If the target account has no usable sign-in method, the user needs help from an
administrator.

Authentication errors do not reveal whether the username is unknown, no password is set, the password is incorrect, or
the third-party identity is unbound. Account Web can display necessary information about the current account. When
verifying another account through a third-party identity or password, Account Web can display its details only after the
user proves control of that account in this interaction.

### Proof scope and invalidation

Proof of account control is valid for one use in the current interaction. The backend ties the proof to the source of
the interaction, the purpose of the operation, the target account, and the identity binding or password credential used
for verification. It does not store the raw credential. For linking, the backend also ties the proof to the pending
third-party identity. For unlinking, it ties the proof to the selected binding instead.

When the user confirms the operation, the credential used for authentication must still be valid and belong to the
target account. Replacing or clearing a password invalidates proof obtained with the previous password. For third-party
authentication, removing the binding, changing its ownership, or disabling the provider invalidates the proof. Linking
the same identity again does not restore the old proof.

If the proof expires or becomes invalid while the interaction remains valid, the user must prove control of the same
account again before confirming the operation.

## Account operations and user authorization

When a user signs in directly through Account Web or manages linked accounts, the interaction ends when the account
operation completes.

When an integrating app requests OAuth authorization, the user first chooses an account or signs in. When the user
confirms sign-in, creates an account, proves account control, or confirms a link, Account Web shows only the account and
third-party identity details needed for that operation.

Account and session changes take effect as soon as sign-in succeeds. Confirming an account operation does not grant the
integrating app new permissions. An OAuth interaction completes successfully only when the backend issues an
authorization code.

### Account session

Session changes resulting from account operations apply only to the current browser. They do not affect other Account
sessions or sign-in state already established by integrating apps.

| Operation | Session handling |
| - | - |
| Choose "Continue" on the sign-in page or confirm sign-in to the current account after third-party authentication | Keep the original session |
| While signed out, confirm sign-in, create an account, or link an identity to an existing account | Create a session for the account used to sign in |
| Switch from account A to B after sign-in confirmation, account creation, or linking | Revoke A's session in the current browser and create a session for B |
| Sign in with an admin-managed password | Create a new session and revoke any existing session in the current browser |
| Link a new third-party identity to the current account | Rotate the current session |
| Attempt to link an identity already bound to the current account or unlink a third-party account | Keep the original session |

When an account operation commits, changes to the account profile, identity bindings, source records, and session must
take effect together. The backend updates interaction progress and records the corresponding audit events at the same
time. Any proof of account control used for the operation becomes invalid.

The backend sends new session credentials to the browser in a cookie only after the operation succeeds. If the operation
fails, it leaves the original session unchanged and creates no new session.

### Effective permissions

[Delegated user access](account-app-integration.md#delegated-user-access) applies to an app, not an individual OAuth
client. For each app, administrators can preauthorize any scopes that Account supports for delegated user access. No
permissions are preauthorized by default. Preauthorization does not affect app-only access.

Account determines the app's effective permissions for the selected account from the user grant and the app's
preauthorized scopes:

| User grant | Effective permissions |
| - | - |
| No grant | Only the app's preauthorized permissions |
| Active | The union of the user's grant and the app's preauthorized permissions |
| Revoked | None. The user must approve the request even if preauthorization covers it |

Changing preauthorization does not change the scope of a user grant. When an administrator narrows preauthorization,
Account immediately invalidates outstanding authorization codes and user tokens whose scopes exceed the app's effective
permissions for that account. Restoring preauthorization does not reactivate those codes or tokens.

### Authorization confirmation

Once users choose "Continue" on the sign-in page or sign in, they cannot switch accounts in this interaction.

If the effective permissions cover the request, Account Web
[requests an authorization code](#authorization-code-issuance) without expanding the user's grant. When Account issues a
code based solely on preauthorization and no grant exists, it creates a revocable grant with an empty scope.

If the effective permissions do not cover the request, the consent page shows the selected account, the app's display
name, and all requested permissions, with separate buttons for "Allow access" and "Deny access". Once the user reaches
this page, Account Web waits for their decision even if the effective permissions later cover the request:

- Allow access: Account adds all requested permissions to the user's grant, including any already covered by
  preauthorization. If the grant was revoked, Account records only the newly approved permissions without restoring
  revoked tokens
- Deny access: Account issues no authorization code and leaves existing grants intact

Completed account operations remain in effect even if the user denies or cancels authorization, the interaction expires,
or the callback is lost.

For example, a user creates an account through GitHub and then denies XBuilder access. The account, GitHub identity
binding, and Account session remain valid. XBuilder receives no authorization code. The next time the user signs in with
the same GitHub identity, Account treats it as bound.

## Interaction state and lifecycle

### Browser binding

Each interaction has its own handle. The handle identifies the interaction. The browser binding verifies that the
request comes from the browser that started it. The Account session identifies the signed-in account. None can
substitute for another.

The backend establishes or reuses a browser binding when creating an interaction. The interaction handle and binding
cookie use separate, unpredictable, high-entropy random values containing no account or interaction state. The binding
cookie is independent of the Account session and follows the
[session cookie security requirements](account.md#token-and-session-strategy). The backend stores only a digest of the
binding value.

Tabs that share a valid binding cookie share a browser binding. Each interaction keeps its own handle, progress, and
authentication results. Concurrent first requests can establish different bindings. If the browser overwrites a binding
cookie, the user must restart the affected interaction.

The backend verifies the browser binding whenever a request reads or acts on an interaction. A user who opens the link
in another browser cannot view the interaction details, take over the interaction, or end it. An IP address or
User-Agent cannot substitute for the binding credential.

### Progress and back navigation

An interaction starts in the `active` state at revision 1. The revision increases by one each time the interaction
progresses.

The backend determines the next step from the interaction's purpose and the results it has verified or committed. The
browser can submit only actions currently allowed by the backend and their inputs. It cannot specify the next step,
third-party identity ownership, or authorization result. It cannot change the target account when confirming sign-in or
linking.

When users refresh the page or navigate back or forward in the browser, Account Web reads the latest state without
resubmitting previous actions. Reading progress does not change interaction state.

Account Web submits only two kinds of actions automatically: processing a third-party authentication result and
requesting an authorization code after sign-in when no user approval is needed. Each tab submits automatically at most
once per interaction revision. If automatic submission is unavailable or interrupted, Account Web rereads progress. The
user can continue manually if the action remains available at the same revision.

Showing or hiding the list of sign-in methods, expanding or collapsing a form, and editing unsubmitted profile data do
not change interaction progress. The page can temporarily keep input for the same identity but need not restore it after
a refresh.

Users can cancel an unfinished interaction. Account Web places text buttons such as "Cancel sign-in", "Cancel linking",
and "Cancel unlinking" at the bottom of the page, separate from back navigation and with enough space to tap.

When the backend accepts a request to go back or change a selection, it updates interaction progress, clears the
previous proof of account control, and invalidates unfinished authentication attempts and unused results from the
previous step. Going back cannot repeat or undo a committed account operation.

| Scenario | User action | Backend handling |
| - | - | - |
| Confirming sign-in, resolving an unbound identity, verifying an existing account, or confirming a link during sign-in | Return to the initial choice of sign-in method | Clear the pending identity and linking target |
| Verifying an existing account or confirming a link during sign-in | Return to the choice between account creation and identity linking | Keep the pending identity and clear the linking target |
| Linking a third-party account from the account page | Choose another identity to link | Keep the initiating account and clear the previous pending identity |
| Linking an identity to an existing account during sign-in or linking a third-party account from the account page | Verify account control again | Keep the pending identity and any target account already established |
| Unlinking a third-party account | Verify account control again | Keep the initiating account and the selected binding |

For example, a user authenticates with GitHub and chooses to link the GitHub identity to an existing account. If the
user switches from WeChat to a password while verifying account control, the backend keeps the pending GitHub identity.
If the user returns to the initial sign-in method selection, the backend clears that identity.

When the user links or unlinks a third-party account from the account page, the target is always the XBuilder account
used to start the operation. A user unlinking an account cannot select a different binding within the same interaction.

### Third-party authentication attempts

An interaction can hold at most one pending identity and have only one valid third-party authentication attempt at a
time.

1. The user chooses an identity provider. The backend determines the third-party app, callback URL, and verification
   requirements and ties the attempt to the updated interaction revision. The provider and purpose of the attempt cannot
   change.
2. The backend generates a single-use `state` and directs the browser to the provider. On callback, it looks up the
   attempt by `state` and verifies the provider and original browser binding.
3. Once these checks pass, the backend marks `state` as used. Even if the user cancels authentication or authentication
   fails, the same `state` cannot be reused. If the provider returns a credential, the backend then verifies it. It
   saves the result only while the attempt is still valid. On success, it saves the verified identity and necessary
   source data. On failure, it saves only a predefined error category.
4. Account Web first reads interaction progress when the browser returns from the provider. It does the same when the
   user returns manually or refreshes the page. When the backend allows the page to process the result, the page follows
   the [automatic submission rules](#progress-and-back-navigation).
5. On receiving the request to continue, the backend checks the interaction revision, current session, authentication
   attempt, and expiry. If the checks pass, it processes the result for the original purpose, ends the attempt, and
   increments the interaction revision.

Automatic processing of an authentication result cannot [confirm sign-in](#bound-identities), create an account, link or
unlink a third-party account, or authorize the integrating app on the user's behalf.

The callback updates only the authentication attempt. It does not change interaction progress or revision and does not
depend on an Account session. The backend does not create accounts, change bindings, create sessions, or complete user
authorization in the callback. The browser can return only to the page the backend selected for this attempt.
Third-party `state` cannot substitute for the interaction handle.

When providers such as Apple return authentication results through a cross-site `form_post`, the browser may omit the
binding cookie. Account Web submits the result through a same-origin request. The backend must verify the request origin
and original browser binding before marking `state` as used and verifying the credential. Callback form credentials must
not be exposed to third-party scripts, placed in URLs, or persisted.

A missing callback does not mean the user cancelled authentication. The user can wait, choose another sign-in method, or
cancel the interaction. If authentication times out, the verification outcome is unknown, or saving the result fails, a
retry must obtain a new third-party credential. Once the user chooses another method or retries, the backend ignores the
previous attempt's result, whether the callback was still pending, verification was in progress, or the result was
already available.

### Concurrency and invalidation

The backend checks the interaction state, revision, and expiry to determine whether an action is allowed. At most one
change can commit against a given revision of an interaction. Duplicate requests cannot create another account, reuse
proof of account control, switch sessions again, record duplicate success events, or issue another authorization code.

A request based on an older revision cannot invalidate the current interaction. On a revision mismatch, Account Web
reads the latest state without automatically replaying the previous choice.

When creating an interaction, the backend records the current valid Account session. If there is none, it records that
the user is signed out. Subsequent operations use a new session only if this interaction created, switched, or rotated
the session.

When the browser requests the state of an active interaction, the backend checks the current sign-in state against the
one on record. On a mismatch, it withholds the details and leaves the interaction unchanged. When the original browser
submits a change for the current revision, the backend invalidates the interaction if the recorded session is no longer
valid, is missing, or has been replaced. It also invalidates the interaction if a session is present when none was
recorded. Even a replacement session for the same account cannot be used to continue the interaction.

If multiple interactions share a browser binding and record the same sign-in state version at creation, at most one can
create, switch, or rotate a session. If the version on the binding has changed at commit time, the backend invalidates
the interaction. It neither commits the account operation nor sets or clears the session cookie.

For example, two tabs share a browser binding and both interactions start before either sign-in succeeds. Once the
backend creates a session for account A, the other tab cannot sign in to account B through its original interaction,
even before the browser receives the new session cookie.

If the user was already signed in when both interactions started and both keep the original session, the user can
authorize different apps in the two tabs.

A third-party identity can have at most one valid binding. The backend rechecks only the bindings the operation relies
on. Once the user returns to the sign-in page, the backend no longer checks the discarded identity. If the binding used
for sign-in or the binding selected for unlinking has been removed or replaced, the interaction becomes invalid. It
cannot proceed with a new binding.

Removing or replacing the binding used to verify account control invalidates the proof. If the operation is still
permitted, the user can verify control of the same target account again in the original interaction.

### Completion and cleanup

| Terminal state | Meaning |
| - | - |
| `completed` | The local operation completed or an OAuth authorization code was issued |
| `cancelled` | The user cancelled the interaction or denied the authorization request. Committed account operations remain in effect |
| `expired` | The interaction expired |
| `invalidated` | A change in identity ownership, session, or another security condition prevents the interaction from continuing |
| `failed` | A service or protocol error prevents the interaction from continuing |

The interaction's expiry time is fixed at creation. Refreshing, going back, and retrying do not extend it.
Authentication attempts and proofs of account control have shorter lifetimes and expire no later than the interaction.

An active interaction enters `expired` as soon as it reaches its expiry time. The backend accepts no further
authentication, account operations, or authorization decisions.

When confirmation, cancellation, expiry, and invalidation race, the backend commits only one terminal state. That state
cannot change. The backend briefly retains the reason the interaction ended and the references needed to identify its
result. It promptly clears any identifiers for third-party identities, display data, authentication results, proofs, and
temporary avatars that are no longer needed.

### Interruption and recovery

Closing a page or leaving the browser does not cancel an interaction. When the user returns in the original browser,
Account Web resumes unfinished operations from the progress saved by the backend. If the interaction cannot be
recovered, the user must start again. An old link cannot bind the interaction to another browser.

If the automatic return to the integrating app is unavailable or interrupted after sign-in, Account Web shows the
destination next to "Continue" whenever the interaction still allows the user to continue manually. The user can also
choose "Cancel access" to end the interaction and stay signed in.

If an account operation has committed but the browser did not receive the new session credential or could not save it,
the user must sign in again. Account uses the saved account and bindings without repeating the operation.

## OAuth integration

Integrating apps use the [OAuth authorization code flow](https://www.rfc-editor.org/rfc/rfc6749.html#section-4.1) with
[pushed authorization requests (PAR)](https://www.rfc-editor.org/rfc/rfc9126.html) and
[PKCE S256](https://www.rfc-editor.org/rfc/rfc7636.html#section-4.2) to request user authorization. Account selection,
sign-in, linking, and authorization confirmation all take place in Account Web.

### Starting authorization

Each authorization request uses a separate `state` and PKCE verifier. The integrating app associates both with the
initiating browser or app instance. Native apps open the authorization URL in the
[system browser or a system authentication session](https://www.rfc-editor.org/rfc/rfc8252.html#section-6).

1. The integrating app submits the authorization parameters to `POST /account/oauth/par`. Account validates the app,
   OAuth client, grant type, redirect URI, scope, and PKCE and returns `request_uri` and `expires_in`.
2. The app directs the browser to `GET /account/oauth/authorize` with only `client_id` and `request_uri`. Account
   verifies their association and redirects the browser to `/sign-in` in Account Web.
3. Account Web creates the interaction. The user chooses an account or signs in and, if prompted,
   [decides whether to authorize the app](#authorization-confirmation).
4. Account redirects the browser to the app's validated redirect URI. The app validates the result. On success, it calls
   `POST /account/oauth/token` with the original OAuth client, redirect URI, and PKCE verifier to exchange the
   authorization code for tokens.

Account validates the redirect URI against the OAuth client's registered URIs or the
[redirect URI rules for preview environments](../develop/account-app-integration.md#oauth-client). Once validated, the
URI cannot change during the interaction. Another OAuth client of the same app cannot replace the original client or
exchange this authorization code for tokens.

### Authorization requests and interactions

The authorization endpoint passes the OAuth client identifier and PAR reference to Account Web. It neither consumes the
PAR nor issues an authorization code.

Account Web creates or resumes an interaction with a same-origin `POST` request. The backend rechecks that the OAuth
client matches `request_uri` and that the PAR has neither expired nor been revoked. On first use, it saves the validated
authorization request and consumes the PAR atomically with interaction creation. Failed creation does not consume the
PAR.

Each PAR corresponds to at most one interaction. The integrating app cannot reuse the same `request_uri` to start
another authorization. If the user reopens the original authorization URL, the backend can resume the interaction only
if `request_uri` is still valid, the interaction is active, and both the browser binding and sign-in state match.

After creating or resuming an interaction, Account Web removes the original request parameters from the address bar and
uses the interaction handle to resume progress.
[Once the `request_uri` expires](https://www.rfc-editor.org/rfc/rfc9126.html#section-4), Account rejects further
requests using that reference. The interaction has its own expiry time. Until then, the original browser can continue
the interaction using its handle and the browser binding.

Disabling an app or OAuth client permanently invalidates its unfinished interactions and unconsumed PARs. Re-enabling it
does not restore them.

### Authorization code issuance

Before issuing a code, the backend uses the saved request to revalidate the interaction, current session, app, OAuth
client, grant type, callback configuration, and requested scope. The account the user chose, the account that owns the
current session, and the account authorizing the app must match.

Unless the user explicitly approved all requested permissions in this interaction, the backend recalculates the
[effective permissions](#effective-permissions). If they do not cover the request, the backend issues no code and
Account Web shows the consent page.

Once validation succeeds, the grant update, interaction completion, and authorization code issuance take effect
together. The backend can issue only one code per interaction. It binds the code to the selected account, that account's
grant for the app, and the OAuth client that initiated the request. Tokens obtained by exchanging the code include only
the permissions approved for this request.

### Results and errors

Account Web requests delivery of the authorization result through a `POST` form. The backend saves the terminal state
before returning the result to the integrating app through a
[`303` redirect](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.12). The redirect only delivers the result
already determined by the backend. It does not change interaction state or repeat an account operation.

Account preserves the redirect URI's existing query parameters and appends the original `state` supplied by the
integrating app. It also appends `code` on success or `error` on failure, never both.

| Result | OAuth response |
| - | - |
| Authorization succeeds | `code` |
| The user cancels the interaction or denies authorization, or the interaction is invalidated | `error=access_denied` |
| The interaction expires | `error=invalid_request` |
| A temporary failure prevents authorization from continuing | `error=temporarily_unavailable` |
| An unrecoverable internal error occurs | `error=server_error` |

At the authorization endpoint or during interaction creation, Account returns an error if the OAuth client or
`request_uri` is invalid or the two do not match. After creation, Account Web displays an error if Account cannot verify
request ownership or no longer trusts the redirect URI. Neither case redirects the browser to the app.

If an OAuth interaction ends in `expired`, `invalidated`, or `failed`, the user can still choose to return to the app
from the original browser during the result retention period. Account Web names the destination in the return option,
for example, "Return to XAtom". The backend verifies the browser binding, terminal state, and redirect URI and returns
only the corresponding error. It does not resume the interaction.

Account Web handles field errors, username conflicts, failed account control verification, cancellation of an individual
authentication attempt, and recoverable third-party service failures. A provider's `access_denied` does not mean the
user denied authorization to the integrating app. Account does not return raw provider errors, identity ownership
details, or internal diagnostics to the app.

The integrating app validates `state` on both success and error callbacks and processes only matching requests that are
still pending. It does not request tokens on an error callback. Once the request ends, the app clears the corresponding
request record and PKCE verifier. Web apps should also remove the callback parameters from the address bar.

### Interruption handling in integrating apps

| Situation | Handling |
| - | - |
| The user cancels sign-in from within the integrating app | Abandon the request and reject late results |
| A code was issued but the app did not receive the callback | Start authorization again. The backend does not resend or replace the code for the original interaction |
| The outcome of code exchange is unknown | Recover only a sign-in result the app saved for this request. If the app cannot confirm success, start authorization again without reusing the code |

## API boundaries

Each endpoint's requests, responses, and errors should be defined in [`docs/openapi.yaml`](../openapi.yaml).

### Integrating apps

Integrating apps request user authorization and receive the result through the
[OAuth authorization code flow](#oauth-integration). They do not call the interaction APIs.

### Account Web

Account Web uses the same-origin proxy at `account.xbuilder.com/api/*` to access `api.xbuilder.com/account/*`. The
browser sends the session and browser binding cookies only to the Account Web host.

| Endpoint | Responsibility |
| - | - |
| `POST /account/interactions` | Create or resume an OAuth authorization interaction or start a local interaction to sign in, link a third-party account, or unlink one. Return the interaction handle and current state |
| `GET /account/interactions/{handle}` | Return progress, allowed actions, and display data for the current step |
| `POST /account/interactions/{handle}/actions` | Accept the action name, required inputs, and expected revision |
| `GET /account/user/identities` | List the third-party accounts linked to the current account |

Authorization parameters for an OAuth interaction come from the validated PAR. The page cannot independently specify an
app, scope, or redirect URI.

Users do not need an existing Account session to start local sign-in or link an identity to an existing account during
sign-in. They need a valid Account session to view or manage linked third-party accounts on the account page.

Interaction state responses include the interaction ID, creation and update times, handle, purpose, status, revision,
and expiry time. Account Web uses the handle rather than the interaction ID to read the interaction and submit actions.

The backend determines allowed actions from interaction progress, authentication results, and proof of account control.
A third-party callback or the expiry of a proof can change the allowed actions without changing the revision. Account
Web uses the latest response.

While an interaction is active, the backend returns the data needed for the current step, such as available sign-in
methods, XBuilder account summaries, display data for third-party identities, or initial profile suggestions. Account
Web uses the user ID in each summary to distinguish accounts and shows the avatar, display name, and username.

For active OAuth interactions, the backend also returns the integrating app's management name and display name along
with the requested permissions. The response includes the app's avatar URL only at the sign-in step.

After an interaction ends, the only possible action is to [return an error to the integrating app](#results-and-errors).
The interaction state response omits the requested permissions. It includes the app's display name to identify the
return destination only if this action is still available during the result retention period.

Interaction state responses exclude credentials, proofs of account control, raw PARs, redirect URIs, and OAuth `state`.

Interaction state responses can include field errors for invalid input. When a user cancels an authentication attempt,
authentication fails, or the identity to link is already in use, Account Web displays a message based on the result
category. The backend does not return raw provider errors or internal diagnostics.

Account Web submits a same-origin `POST` form to start or retry direct authentication, process a direct authentication
result, continue to the integrating app, approve authorization, cancel an OAuth interaction, or return an error to the
app. When navigation is needed, the backend uses `303` to redirect the browser to the appropriate Account Web page, the
provider, or the integrating app.

Other actions use JSON and normally return the latest interaction state. For username checks, the backend checks
interaction state, revision, expiry, and allowed actions as usual, but returns only availability or the relevant field
error. It neither saves profile data nor changes progress or revision.

For each binding, `GET /account/user/identities` returns an opaque reference, the provider and its enabled status, the
display name, avatar preview, binding time, and whether the user can unlink the account. To start unlinking, the backend
uses the reference to find the binding under the current account.

For unlinking, Account Web uses a single interaction state response to show the selected third-party account, the
accounts that will remain linked, and their availability for sign-in. When the user confirms, the page submits only the
confirmation action and the revision from that response, not the list.

The user's list of linked accounts and the administrator's identity binding list use different response structures. Both
the interaction APIs and the user's list of linked accounts omit stable subject identifiers, subject namespaces,
third-party app-specific identifiers, internal binding IDs, and original third-party avatar URLs. The administrator
endpoint for listing identity bindings retains its existing permissions and field restrictions.

### Third-party identity providers

Account registers a fixed callback URL under the Account Web domain with each provider. It does not pass the interaction
handle to the provider. The provider returns the authentication result through the browser to that URL. Account
validates the single-use `state` to identify the corresponding
[third-party authentication attempt](#third-party-authentication-attempts).

| Endpoint | Responsibility |
| - | - |
| `GET /account/identity-providers/{provider}/callback` | Receive authentication results in query parameters |
| `POST /account/identity-providers/{provider}/callback` | Receive authentication results in a submitted form |

## Security and auditing

### Request and data protection

When Account Web creates an interaction or submits an action, the backend validates the request's `Origin` or applies
equivalent CSRF protection. This applies even before sign-in. `GET` requests do not advance the interaction. The backend
rate-limits interaction creation, password authentication, third-party authentication, and username checks separately.

Sensitive pages must block embedding by other pages. Interaction pages, lists of linked accounts, third-party callback
responses, integrating app callback pages, mutation responses, and protocol redirects must not be cached.

Interaction and callback pages that submit same-origin `POST` forms must preserve the
[`Origin` needed for request validation](https://fetch.spec.whatwg.org/#append-a-request-origin-header) and limit
`Referer` to the origin. Neither protocol redirects nor other pages carrying interaction or callback data may send
`Referer`. Redirects and handling of sensitive parameters follow
[OAuth security best current practice](https://www.rfc-editor.org/rfc/rfc9700.html).

Account Web displays third-party usernames, display names, and similar data as plain text and limits their length. When
fetching third-party avatars, the backend can access only public network resources over allowed protocols. The same
restrictions apply after redirects. The backend also limits image types, file sizes, and decoded dimensions. Temporary
avatars have their own expiry.

Third-party credentials are used only for immediate verification and are not saved in interactions or source records.
Authorization codes appear only in authorization responses, never in interaction state. The backend retains only the
verification data needed to exchange a code.

The following data must not appear in logs, audit records, monitoring, or analytics:

- Passwords and values derived from them, third-party credentials, session credentials, proofs of account control,
  authorization codes, tokens, PKCE verifiers, and client secrets
- Interaction handles, browser binding values, PAR references, and the respective `state` values for the integrating app
  and third-party authentication
- Stable subject identifiers, third-party app-specific identifiers, raw provider responses, and temporary avatar
  locations

Logs of request paths, query parameters, request bodies, or response `Location` headers must exclude all of the above.

### Audit and security events

Account changes use the platform's existing audit facilities. At a minimum, record these successful operations:

- Creating an account and linking its initial identity
- Linking a third-party identity
- Unlinking a third-party identity
- Switching the signed-in account in the current browser

Audit records distinguish the target account from the account used after the operation. If the user was signed in when
the interaction started, also record that initial account separately. Each record identifies the interaction, source,
purpose, and any app, OAuth client, and sessions involved.

For operations involving a third-party identity, the audit record must also identify the relevant identity. When a user
switches from account A to B with an admin-managed password, the backend records the switch without associating a
third-party identity.

When a user links or unlinks a third-party account for an existing XBuilder account, the audit record must be traceable
to the proof of account control without recording credential values. When adding a binding to the current account,
record the session rotation in the same audit event.

If the backend cannot guarantee the required audit record, it must not commit the account change. Changes that did not
take effect cannot be recorded as successful. Reprocessing a request must not produce duplicate success events.

Security monitoring covers successful and failed verification of account control, other authentication failures, request
replay, authentication purpose mismatches, identity ownership conflicts, and attempts to change the target account
outside the interaction flow. Failure to deliver a monitoring event cannot change an authentication or authorization
denial.

Ordinary field errors, username conflicts, [back navigation or changes of selection](#progress-and-back-navigation)
within the flow, abandoned operations, interaction expiry, and temporary provider failures are used only for diagnostics
or statistics by default. They are not recorded as account changes.

Auditing uses only predefined fields and event categories. It does not store full profiles or unprocessed exceptions.
Investigations use internal correlation identifiers that cannot be used to replay requests. IP addresses and User-Agent
values are supplementary information only. Treat them as personal data with explicit access restrictions and retention
periods.

## Initial delivery scope

In the initial release, integrating apps can open Account Web in a browser or system authentication session for OAuth
authorization. Users can also visit Account Web directly to sign in, view their profiles, and manage linked third-party
accounts. Both entry points use the same account selection, creation, and linking rules.

The initial release excludes:

- Sign-in and authorization flows that cannot run through Account Web in restricted environments such as WeChat Mini
  Programs
- Account recovery
- Self-service username changes for existing accounts
- Custom avatar uploads during account creation
- User-visible account activity history
- Risk scoring, device trust, or multi-factor authentication policies

## Existing accounts and integrations

Existing third-party identity bindings remain valid. The backend can locate the original account through supported
legacy mappings but normalizes only bindings that still exist. It cannot restore removed bindings. Introducing
interactions does not require bulk migration of existing bindings. Account does not retroactively identify, merge, or
reassign legacy accounts.

Account counts unrevoked grants when [calculating effective permissions](#effective-permissions). The previous flow
could record a grant on sign-in, so an existing grant does not necessarily indicate explicit user approval.

Integrating apps that previously submitted third-party credentials through PAR switch to Account Web for authentication
in environments that support a browser or system authentication session.

Before Account removes the third-party credential parameters from PAR, all callers that depend on them must migrate or
stop using that integration path. This includes callers in restricted environments. After removal, if a request contains
`xbuilder_provider` or `xbuilder_provider_code`, Account returns `invalid_request`. It must not ignore the credentials
and use the current account instead.

Account Web obtains available identity providers from interaction state and starts third-party authentication or
password sign-in through the interaction APIs. Once integrations have migrated, Account removes the standalone sign-in
endpoints `GET /account/identity-providers`, `GET /account/identity-providers/{provider}/authorize`, and
`POST /account/session`. Session lookup, sign-out, and session management endpoints retain their responsibilities.

## References

- [XBuilder Account hosted interaction research (#3336)](https://github.com/goplus/builder/issues/3336)
- [NIST SP 800-63B: Authenticator event management](https://pages.nist.gov/800-63-4/sp800-63b/events/)
- [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)
