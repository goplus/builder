# XBuilder Account phone sign-in and OAuth Authorization Challenge technical design

XBuilder Account uses the same logic for phone number verification, account selection, and account creation in hosted
sign-in and OAuth Authorization Challenge. Hosted sign-in uses the interaction APIs to submit account operations and
manage Account sessions. With Authorization Challenge, the integrating app's backend requests an authorization code
directly. Account does not read, create, or change an Account session.

This document defines the data model, APIs, transactions, and integration for
[XBuilder Account phone sign-in and OAuth Authorization Challenge](../product/account-phone-sign-in-and-authorization-challenge.md).
See the [XBuilder Account hosted interaction technical design](account-hosted-interaction.md) for interaction and
authorization processing and the [XBuilder Account facades technical design](account-facades.md) for facade bindings and
callbacks. [`docs/openapi.yaml`](../openapi.yaml) defines the complete OpenAPI contract and is updated alongside
endpoint implementation and frontend integration.

## Implementation structure

### Backend

The Account backend resides in [goplus/builder-backend](https://github.com/goplus/builder-backend). `InteractionService`
handles hosted sign-in interactions. `AuthorizationChallengeService` handles authorization requests submitted directly
by integrating apps. Both call the same `PhoneVerificationService`. Each saves the verification result and request
progress in its own transaction.

| Module | Responsibility |
| - | - |
| `cmd/xbuilder-backend` | Register routes, validate request origins and credentials, and parse JSON or OAuth form data |
| `internal/controller` | Validate inputs according to the interaction action or OAuth request, build responses, and map errors |
| `internal/account` | Track verification progress, call the SMS service, handle changes to accounts, sessions, and grants, and look up phone number bindings and phone number associations |
| `internal/model` | Define persistence models for phone number bindings, verification records, interactions, and authorization flows |
| `internal/audit` | Record audit events in the same transaction as the corresponding change to an account, grant, or integration configuration |

### Frontend

In [goplus/builder](https://github.com/goplus/builder), hosted sign-in uses the interaction APIs and the admin console
uses the management APIs.

| Module | Responsibility |
| - | - |
| `gui/src/apps/account` | Handle phone sign-in, account control verification, and sign-in method management in Account Web |
| `gui/src/apis/account` | Wrap interaction requests and queries for the current account's bindings |
| `miniprogram/pages/account/index` | Handle phone sign-in and account control verification during authorization interactions in Account WeChat |
| `miniprogram/pages/account/verify` | When helping Account Web verify account control, explain whether the user is linking, changing, or unlinking a phone number |
| `gui/src/apps/xbuilder/pages/admin` | Configure preauthorized scopes for apps, validate OAuth client settings for each integration method, and manage access to Authorization Challenge |
| `gui/src/apis/admin/account.ts` | Wrap management requests for apps and OAuth clients |

## Data model

The new tables follow the conventions for primary keys, timestamps, nullable columns, and enums in the
[interaction data model](account-hosted-interaction.md#data-model). The tables below omit the following fields from
`model.Model`: `id`, `created_at`, and `updated_at`. Columns not marked nullable are `NOT NULL`.

### Phone number bindings

Each row in `account_user_phone_number` represents an active binding between an account and a phone number.

| Field | PostgreSQL type | Meaning |
| - | - | - |
| `user_id` | `bigint` | Account linked to the phone number, referencing `user.id` |
| `phone_number_hash` | `bytea` | Keyed digest used to find all bindings for the same phone number |
| `phone_number_ciphertext` | `bytea` | Encrypted phone number used to send SMS messages, display the masked number, and retrieve the full number |

A unique index on `user_id` limits each account to one phone number. The index on `(phone_number_hash, id)` supports
listing all bindings for a number in ascending order of binding ID. When
[adding a binding](#writing-phone-number-bindings), the backend serializes the limit check by phone number. It counts
bindings across all apps and OAuth clients.

Unlinking a phone number deletes the binding record. To change a phone number, the backend deletes the original binding
and inserts a new one in the same transaction rather than updating the number in place. Linking the same number again
also creates a new binding ID.

### Interactions and authorization requests

Hosted sign-in uses [`account_interaction`](account-hosted-interaction.md#interaction) to track progress during phone
sign-in and account management operations. The backend sets `original_phone_binding_id` (`bigint`, nullable) only for a
phone number change. It stores the ID of the binding in place when the operation started. Both phone number and
third-party account unlinking use `removal`, which identifies the selected binding and each remaining binding by type
and ID. These IDs have no foreign key constraints because the original bindings may have been deleted.

In `account_oauth_client`, `authorization_challenge_enabled` (`boolean NOT NULL`) indicates whether the OAuth client may
use Authorization Challenge. See [OAuth client registration](#oauth-client-registration) for the requirements.

In addition to PARs, `account_auth_flow` stores the following two types of records. Both reference the app and OAuth
client as described in [Authorization flow state](account-app-integration.md#authorization-flow-state).

| `flow_type` | `handle_hash` | `payload` |
| - | - | - |
| `3`, `authorizationChallenge` | Digest of `auth_session` | The request's `scope`, `codeChallenge`, `codeChallengeMethod`, optional `accountDisplayHint`, and current step |
| `2`, `authorizationCode` | Digest of the authorization code | The original request's `scope`, `codeChallenge`, and `codeChallengeMethod`, plus fields specific to how the code was issued |

The backend calls `GenerateOpaqueSecret` separately for `auth_session` and the authorization code and computes their
digests with `HashOpaqueSecret`. The request record leaves `user_id` and `grant_id` null. When issuing the authorization
code, the backend creates a separate record linked to the selected account and the user grant.

For codes issued through Authorization Challenge, `payload` contains `"authorizationChallenge": true` and omits
`redirectURI`. For codes issued through hosted sign-in, it contains the full `redirectURI` and omits the flag. The
backend rejects the exchange if both fields are present, both are absent, or either has an invalid value.

### Phone number verification records

Each row in `account_phone_verification` represents one attempt to send a code and the result of verifying that code.

| Field | PostgreSQL type | Meaning |
| - | - | - |
| `interaction_id` | `bigint`, nullable | Hosted sign-in interaction, referencing `account_interaction.id` |
| `auth_flow_id` | `bigint`, nullable | Authorization Challenge request, referencing `account_auth_flow.id` |
| `purpose` | `smallint` | Sign-in, account control verification, or verification of a new phone number |
| `phone_number_hash`, `phone_number_ciphertext` | `bytea` | Digest and ciphertext of the phone number to verify |
| `phone_binding_id` | `bigint`, nullable | ID of the phone number binding used to verify account control when the target account is known. There is no foreign key constraint because the original binding may have been deleted |
| `code_mac` | `bytea`, nullable | Verification value for the current code, cleared when the code becomes invalid or verification succeeds |
| `verified_at` | `timestamptz`, nullable | Time of successful verification |
| `candidates` | `jsonb`, nullable | List of [eligible accounts](#eligible-accounts) determined when verification succeeds |
| `expires_at` | `timestamptz` | Expiry time of the current code or verification result |

The backend sets exactly one of `interaction_id` and `auth_flow_id`. Separate unique indexes cover
`(interaction_id, purpose)` and `(auth_flow_id, purpose)`. An interaction can retain verification records for different
purposes. For example, when changing a phone number, the user verifies the original number to prove account control and
the new number to confirm the change.

## Phone number verification

### Phone numbers and verification purposes

The APIs use [E.164](https://www.itu.int/rec/T-REC-E.164/en) phone numbers that include the country or region code. A
number starts with `+` followed by up to 15 decimal digits. The first digit cannot be 0. The client converts local
numbers based on the country or region the user selects. The backend accepts only the canonical format and checks the
deployment configuration to ensure the number falls within a range supported by the SMS service. It does not infer the
country or region code from the IP address.

The backend computes an [HMAC-SHA-256](https://pkg.go.dev/crypto/hmac) digest of the canonical number and uses it to
look up bindings, rate-limit requests, and [lock the number](#lock-order). It encrypts the number with
[AES-GCM](https://pkg.go.dev/crypto/cipher#NewGCMWithRandomNonce), using the digest as additional authenticated data.
Phone number lookup, phone number encryption, and code verification each use a separate key. Interaction responses
include only masked numbers, such as `+1 *** *** 0123`. Only
[`GET /account/user/phone-number`](#reading-phone-numbers-and-looking-up-phone-number-associations) returns the full
phone number.

The backend determines the verification purpose from the request source and the current operation. It does not accept a
purpose from the caller. Authorization Challenge allows only `signIn`.

| `purpose` | Phone number source | Verification result |
| - | - | - |
| `signIn` | User input | Determine the eligible accounts and allow the user to select or create an account under the [sign-in rules](../product/account-phone-sign-in-and-authorization-challenge.md#available-actions-at-sign-in). Only hosted sign-in supports linking the phone number to an existing account |
| `proveAccountControl` | The target account's binding if the target is known, otherwise user input | Issue proof of account control only for the target account. If the target is unknown, the user must select an account first |
| `verifyNewPhoneNumber` | User input when linking or changing a phone number on the account page | Confirm only the current operation to link or change the number |

When verifying control of a known target account by phone, the backend sends the code only to the number linked to that
account. It must use `phone_binding_id` to recheck that the binding still belongs to the target account both when
verifying the code and when using the proof.

### Sending and resending codes

The backend uses [`crypto/rand`](https://pkg.go.dev/crypto/rand#Int) to generate a uniformly random four-digit code from
`0000` through `9999`, preserving leading zeros. A four-digit code falls short of the six decimal digits required by
[NIST SP 800-63B-4, Section 3.1.3.2](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/).

1. The backend checks request ownership, the current step, and the inputs and applies rate limits by source. When
   sending a code, it does not check whether the number the user entered is already linked to an account or has room for
   another binding.
2. Following the [lock order](#lock-order), the backend locks the parent request, verification record, and phone number.
   It rechecks the purpose, sending rate, and number of failed verification attempts. If a rate limit blocks a resend,
   the backend leaves the original code unchanged. If the resend is allowed and the original code is still valid, the
   backend computes a verification value using the original record ID and the new code. If the value matches the
   original `code_mac`, it generates another code.
3. For a resend, the backend first deletes the previous record. After inserting the new record, it computes HMAC-SHA-256
   over the new record ID and the code, then commits the verification value, expiry time, and request progress together.
4. The backend calls the SMS service only after the transaction commits. Account identifies the initiator from the local
   operation or the verified app and selects the SMS template according to the
   [verification purpose](../product/account-phone-sign-in-and-authorization-challenge.md#phone-number-verification). It
   uses the sign-in template with a hint only if the initial Authorization Challenge request included an
   [account display hint](#starting-an-authorization-request). Resends use the original hint. The integrating app cannot
   choose the template or change its fixed text.

If the SMS service explicitly rejects the send request, the backend locks the parent request again and checks the
verification record ID to identify the attempt. It clears `code_mac` and records the failure only if that attempt is
still awaiting verification. For a hosted sign-in interaction, it also increments the revision. If the outcome is
unknown, the backend keeps the current code valid so the user can submit it if the message arrives. The backend does not
resend automatically.

When the user corrects a number, the backend clears the verification record for that purpose in the current request
before accepting the new number.

### Code verification and rate limiting

Both `verificationCode` in hosted sign-in and `verification_code` in Authorization Challenge must be strings matching
`^[0-9]{4}$`. While holding the lock on the parent request, the backend checks the verification record, purpose, and
expiry and compares the verification values with [`hmac.Equal`](https://pkg.go.dev/crypto/hmac#Equal). On success, it
clears `code_mac`, sets `verified_at`, changes `expires_at` to the expiry time of the verification result, and saves the
result according to its purpose. If the same correct code is submitted concurrently, only one submission can advance the
request.

The backend uses `internal/ratelimit` and a shared Redis instance to limit requests by source IP address, facade
binding, or OAuth client. Authorization Challenge also applies rate limits by the digest of `auth_session`. The limits
on sending and verifying codes apply to each phone number across all facades and purposes. The initial limits are:

| Operation | Limit per phone number | Handling when the limit is reached |
| - | - | - |
| Send an SMS message | At most once every 60 seconds and 5 times per hour | Do not send a message. Return the earliest retry time |
| Verify a code | At most 3 failed attempts in 10 minutes | End the current verification. Until the restriction expires, do not send codes to this number or verify codes for it |

The backend checks the failure count while holding the phone number lock. It counts a failure only if the input is well
formed and the current code is valid but the verification values do not match. Resending a code, switching facades, and
starting a new request do not reset the count.

If the current attempt brings the failure count to the limit, the backend invalidates the current verification and
commits the change before returning an error. Until the restriction expires, other requests to send or verify codes for
the same number return `429` with `Retry-After` without advancing verification or affecting existing verification
results. If the rate limiter times out or is unavailable, the backend does not send a code, accept a verification
result, or change the existing verification state.

### Eligible accounts

For phone sign-in, the backend looks up bindings by the phone number digest and builds the list of eligible accounts in
the transaction that verifies the SMS code. For account control verification, it builds the list only if the target
account is unknown. It does not build a list when verifying a new number.

The list includes only accounts available for sign-in at the time of verification, in ascending order of binding ID.
Each entry in `candidates` stores only the user ID and the phone number binding ID at that time. The backend stores an
empty list if no accounts are eligible and SQL `NULL` if it did not build a list.

When resuming a request, the backend returns only accounts on the original list that are still available for sign-in and
whose original bindings are still valid. It does not add other accounts.

During sign-in, the user can create an account or add a binding only if the number currently has fewer than 3 bindings.
Accounts temporarily unavailable for sign-in still count toward the limit, so the length of the list cannot determine
whether another binding is allowed.

When the user submits a selection, the backend looks up the current verification record by request and purpose. If the
user ID is not on the original list, the backend treats it as an input error without looking up the account. Otherwise,
it must [recheck the account and binding](#commit-conditions) to confirm that the account is still available for sign-in
and the original binding ID still refers to the same account and phone number. If either check fails, the user must
verify the phone number again, even if the same number has been relinked to the account.

## Hosted sign-in

Account Web and Account WeChat follow the existing rules for
[facade bindings and sessions](account-facades.md#facade-bindings-and-sessions). Both facades support phone sign-in in
`authorize` interactions. Only Account Web supports local sign-in through `signIn` and lets users view and manage
bindings on the account page. Linking a phone number to an existing account during sign-in does not require a prior
Account session.

### Reading bindings and starting operations

Account Web uses the current browser's Account session to call `GET /account/user/phone-number` and
[`GET /account/user/identities`](account-hosted-interaction.md#list-of-linked-accounts). Both requests require the
`expectedSessionID` query parameter, set to the value that `GET /account/session` returned in `id` when the page loaded
the account profile. The backend returns `401` if there is no valid session, `400` if the parameter is missing or
malformed, and `409` if the session IDs do not match. Integrating apps can also call `GET /account/user/phone-number` to
[read the phone number with a user access token](#reading-phone-numbers-and-looking-up-phone-number-associations).

When the caller uses an Account session to read the phone number, `enabled` indicates whether phone sign-in is enabled
in the current deployment. If no number is linked, `binding` is `null`. Otherwise, the response includes the full number
and binding details regardless of the value of `enabled`:

```json
{
  "enabled": true,
  "binding": {
    "phoneNumberRef": "Ensr0upeChvEFhQcpWXY1yvJOFdnCEfPPpZBtqJnP5g",
    "phoneNumber": "+12025550123",
    "boundAt": "2026-08-06T09:45:00Z",
    "removable": true
  }
}
```

`phoneNumberRef` follows the
[generation and validation rules for `identityRef`](account-hosted-interaction.md#list-of-linked-accounts). The backend
sets `info` to `xbuilder/account/phone-number-ref/v1` for key derivation. The two references identify a phone number
binding and a third-party account binding, respectively, in the current session. They are not interchangeable, and
neither can substitute for proof of account control.

`phoneNumber` is the linked number in E.164 format. `boundAt` is the creation time of this binding.

Each query computes `removable` in its own read-only transaction using all bindings for the current account. Neither
query depends on the other endpoint's response or on which page of third-party accounts the caller requests. The value
is `true` only if at least one [sign-in method remains available](#rechecking-unlink-requests) after removing the
specified binding.

Account Web starts management operations through `POST /account/interactions`. All three interaction types below require
a valid Account session and start at `proveAccountControl`. In the transaction that creates the interaction, the backend
checks the current session and binding and sets the current account as the target for the entire operation.

| `type` | Other inputs | Creation requirements |
| - | - | - |
| `addPhoneNumber` | `expectedSessionID` | The current session ID matches the one used to load the account profile, phone sign-in is enabled, and the current account has no linked phone number |
| `changePhoneNumber` | `phoneNumberRef` | The reference matches the phone number binding in the current session and phone sign-in is enabled |
| `removePhoneNumber` | `phoneNumberRef` | The reference matches the phone number binding in the current session and at least one sign-in method will remain available after unlinking |

The backend returns `401` if there is no valid session and `409` if the creation requirements in the table are not met.
`removeIdentity` still identifies the third-party account by `identityRef`. The backend also checks the conditions for
unlinking when creating that interaction.

### Submitting phone number verification actions

`GET /account/interactions/{handle}` returns the
[current step and available actions](account-hosted-interaction.md#reading-progress). The facades submit the following
phone number verification actions through `POST /account/interactions/{handle}/actions` with a JSON body containing
`action`, the inputs for that action, and `expectedRevision`. Phone numbers and verification codes are strings. The
backend validates the request structure against `action`, then rechecks the inputs against the current step and the
target account, if known.

| Step | Action | Input and handling |
| - | - | - |
| `signIn` | `sendPhoneCode` | Submit `phoneNumber` to send a code to the number used for sign-in |
| `proveAccountControl` | `sendPhoneCode` | Submit `phoneNumber` if the target account is unknown. The backend rejects this field if the target is known |
| `enterPhoneNumber` | `sendPhoneCode` | Submit `phoneNumber` to send a code to the new number being linked or used to replace the current number |
| `verifyPhoneNumber` | `resendPhoneCode` | Send another code to the number being verified. The backend does not accept a number or purpose |
| `verifyPhoneNumber` | `verifyPhoneNumber` | Submit `verificationCode`. The backend processes the result according to the current verification purpose |

After the backend sends a code, the interaction advances to `verifyPhoneNumber`. The response includes `purpose`,
`maskedPhoneNumber`, `codeExpiresAt`, and `resendAt`, which specify the
[verification purpose](#phone-numbers-and-verification-purposes), the masked number being verified, the code's expiry
time, and the earliest time the user can request another code, respectively. If no code is valid, the backend omits
`codeExpiresAt` and does not offer the verification action. Once the resend restriction expires, reading progress again
makes `resendPhoneCode` available as long as verification is still in progress. The revision need not change.

If the phone number or code is malformed, or the user submits the original number as the new one, the backend sets the
corresponding entry in `fieldErrors` to `invalid` without incrementing the revision. For an incorrect code, the backend
records the failure, increments the revision, and returns `200` with the updated interaction state. If the user can
retry, `resultCode` is `authenticationFailed`. If the user submits an expired code, `resultCode` is `phoneCodeExpired`.
If the SMS service explicitly rejects the send request, it is `phoneCodeSendFailed`.

When the number of failed attempts reaches the limit, the backend ends the current verification,
[returns to the step appropriate for its purpose](#back-navigation-and-recovery), and sets `resultCode` to
`phoneVerificationBlocked`. If a request temporarily exceeds the rate limit, the backend returns `429` with
`Retry-After`. If the rate limiter is unavailable, it returns `503`. Neither response advances the interaction.

### Selecting an account and submitting account operations

After the user verifies the phone number for sign-in, the interaction advances to `resolvePhoneNumber`. During account
control verification, the interaction advances to `selectTargetAccount` only if the target account is unknown and at
least one account is eligible. Both steps return `maskedPhoneNumber` and the list of eligible accounts in `accounts`.
Each entry is an [XBuilder account summary](account-hosted-interaction.md#reading-progress).

The backend offers `selectAccount` only when the list is not empty. This action requires `userID` set to the selected
account's `id`. No other action accepts `userID`.

At `resolvePhoneNumber`, the backend offers `checkUsername`, `createAccount`, and `linkAccount` and returns
`profileSuggestion` only if the total number of bindings is below the limit. In this object, `username` is a randomly
generated suggestion, `displayName` is `null`, and `defaultAvatar` is a preview of the default avatar. If the number has
reached the binding limit and no accounts are eligible, the user can only choose another sign-in method or cancel
sign-in.

| Step | Action | Input and handling |
| - | - | - |
| `resolvePhoneNumber` | `selectAccount` | Recheck the account and binding, then sign the user in to the selected account |
| `resolvePhoneNumber` | `checkUsername` | Submit `username` to check its format and availability without reserving it |
| `resolvePhoneNumber` | `createAccount` | Submit `username`, `displayName`, and `"avatarSource": "default"` to create an account, link the phone number, and sign the user in |
| `resolvePhoneNumber` | `linkAccount` | Submit `targetSource` and proceed to `proveAccountControl` to [verify account control](#verifying-account-control) |
| `selectTargetAccount` | `selectAccount` | Recheck the account and binding, then issue proof of control only for the selected account |
| `confirmLink` | `confirmLink` | Complete the link or change using the target account and the pending identity or phone number recorded in the interaction |
| `confirmRemoval` | `confirmRemoval` | Recheck the selected and remaining bindings recorded in the interaction, then remove the selected binding |

Selecting an account at `resolvePhoneNumber` confirms sign-in without the `confirmSignIn` step used for third-party
sign-in. A `signIn` interaction ends after successful account selection, account creation, or confirmation of a link. An
`authorize` interaction advances to `completeAuthorization` or `reviewPermissions` based on the
[effective permissions](account-hosted-interaction.md#user-grants-and-authorization-codes). Only the former allows the
page to submit `continueToApp` automatically.

If `userID` is not on the [original list for this verification](#eligible-accounts), the response includes
`"fieldErrors": { "userID": "invalid" }` and the interaction revision stays the same. If the selected account is no
longer available for sign-in or the original binding is no longer valid, the backend clears this verification result. It
follows the rules for `chooseSignInMethod` during sign-in and for `verifyAgain` during account control verification.

For example, a user starts local sign-in in Account Web. The page receives revision 2 after submitting `sendPhoneCode`.
Once the user enters the code, the page submits:

```json
{
  "action": "verifyPhoneNumber",
  "verificationCode": "0528",
  "expectedRevision": 2
}
```

If the number is linked to three accounts but only one is available for sign-in, the response is:

```json
{
  "id": "831",
  "createdAt": "2026-08-06T09:50:00Z",
  "updatedAt": "2026-08-06T09:51:00Z",
  "handle": "ucB1uPvN8RqAJj-tHB8Sjj5PFyhHTy8ocpN1DZYZzTs",
  "type": "signIn",
  "status": "active",
  "revision": 3,
  "expiresAt": "2026-08-06T10:10:00Z",
  "step": "resolvePhoneNumber",
  "actions": ["selectAccount", "chooseSignInMethod", "cancel"],
  "maskedPhoneNumber": "+1 *** *** 0123",
  "accounts": [
    {
      "id": "83",
      "username": "lin_jia",
      "displayName": "林嘉",
      "avatar": "https://avatars.example.com/jia.png"
    }
  ]
}
```

Only after the user selects that account does the page submit:

```json
{
  "action": "selectAccount",
  "userID": "83",
  "expectedRevision": 3
}
```

### Verifying account control

When the user submits `linkAccount` during sign-in, setting `targetSource` to `currentSession` fixes the target as the
current account. With `authentication`, the result of this verification determines the target. The backend accepts only
`authentication` when the user is signed out. Operations started from the account page always target the current
account.

`proveAccountControl` continues to support `authenticate` and `proveWithPassword`. When phone sign-in is enabled, it
also supports verification through `sendPhoneCode`:

- If the target account is known, the backend returns `targetAccount`. It offers `sendPhoneCode` only if the account has
  a linked phone number and shows the number used for verification in `maskedPhoneNumber`. Successful verification
  produces proof of account control directly without returning a list of eligible accounts
- If the target account is unknown, the backend checks the [list of eligible accounts](#eligible-accounts) after SMS
  verification succeeds. If the list is not empty, the interaction advances to `selectTargetAccount` so the user can
  choose the target account. If the list is empty, the backend clears the result of this account control verification
  and returns to `proveAccountControl` with `authenticationFailed`

When the user links a third-party identity or phone number to an existing account during sign-in, the initiating facade
displays the pending identity or number at `proveAccountControl`, `verifyPhoneNumber`, and `selectTargetAccount` using
`pendingIdentity` or `pendingMaskedPhoneNumber`. `maskedPhoneNumber` refers only to the number used to verify account
control.

When the user adds a third-party account from the account page and the pending identity came from assisted
authentication, the backend rechecks that the identity is still valid before accepting `sendPhoneCode`. Once the
transaction to send the code commits, the backend retains the pending identity for the
[lifetime of the interaction](account-hosted-interaction.md#expiry-and-cleanup), regardless of whether the message
arrives.

The [assisting facade](account-facades.md#pairing-the-assisting-facade) calls
`GET /account/authentication-attempts/{reference}` to read the authentication details. When `purpose` is
`proveAccountControl`, the facade uses `interactionType` to explain why verification is required. `authorize` and
`signIn` indicate linking to an existing account during sign-in. `addPhoneNumber`, `changePhoneNumber`, and
`removePhoneNumber` indicate linking, changing, and unlinking a phone number on the account page, respectively. The
assisting facade receives neither phone numbers nor details of eligible accounts.

[Proof of account control](account-hosted-interaction.md#proof-of-account-control) records the type and ID of the
binding or credential used for verification, distinguishing phone number bindings, third-party account bindings, and
password credentials. For verification by phone, the proof's lifetime starts when SMS verification succeeds. Selecting
an account does not restart it. The proof applies only to the target account and the object of the operation in this
interaction. When linking a phone number during sign-in, the backend saves the ID of the verification record for the
sign-in number. When adding a binding from the account page, the proof covers only that operation. When changing or
removing a binding, the backend must also check the original binding ID.

After verification, the backend determines the next step based on what the user is linking, changing, or unlinking:

| Scenario | Handling |
| - | - |
| Link a phone number to an existing account during sign-in | Recheck the [conditions for linking](#writing-phone-number-bindings) for the target account. If they hold, proceed to `confirmLink` |
| Link or change a phone number on the account page | Proceed to `enterPhoneNumber` to verify the new number. After the user proves account control again, skip this step if the verification result for the new number is still valid. Recheck the [conditions for linking](#writing-phone-number-bindings) and proceed to `confirmLink` if they hold |
| Link a third-party account | Keep `pendingIdentity` and proceed to `confirmLink` |
| Unlink a phone number or third-party account | [Recheck the conditions for unlinking](#rechecking-unlink-requests) and proceed to `confirmRemoval` if they hold |

If the proof of account control is still valid and came from
[assisted authentication](account-facades.md#processing-authentication-results), the responses at `enterPhoneNumber`,
`confirmLink`, and `confirmRemoval` include `authenticatedIdentity` for the initiating facade. The response at
`verifyPhoneNumber` omits this field. Once the user starts verifying account control again or the proof becomes invalid,
the backend no longer returns the previous identity.

`confirmLink` returns `targetAccount`. It returns `pendingIdentity` when linking a third-party account and
`pendingMaskedPhoneNumber` when linking or changing a phone number. When changing a number, it must also return
`originalMaskedPhoneNumber`. The numbers the user reviews come from the verification record for the current interaction
and the original binding.

`confirmRemoval` returns `selectedIdentity` when unlinking a third-party account and `selectedPhoneNumber` when
unlinking a phone number. `remainingIdentities` lists all third-party accounts that will remain linked and is an empty
array if none will remain. If a phone number will remain linked, the response also includes `remainingPhoneNumber`. Each
phone number summary contains `maskedPhoneNumber`, `boundAt`, and `enabled`. Third-party accounts still use
`provider.enabled` to indicate availability. The confirmation page uses only these fields from a single response.

### Back navigation and recovery

When the backend accepts a request to go back or change a selection, it ends the current authentication attempt and
clears verification records that no longer apply. Going back, changing a selection, or cancelling leaves the original
session unchanged.

| Action | Destination | Handling |
| - | - | - |
| `chooseSignInMethod` | `signIn` | Clear the pending identity, profile suggestions, target account, proof, and all phone number verification records for this interaction |
| `chooseResolution` | `resolvePhoneNumber` or `resolveIdentity` | Keep the profile suggestions and either the number verified for sign-in or the pending third-party identity. Clear the target account, account control verification, and proof |
| `chooseProvider` | `addIdentity` | When choosing another third-party account on the account page, keep the current account and clear the pending identity, account control verification, and proof |
| `verifyAgain` | `proveAccountControl` | Clear the account control verification, proof, and unlinking confirmation list. Keep the target account if known, the object of the operation, and any still-valid verification result for the number to link |
| `editPhoneNumber` | `enterPhoneNumber` | When correcting a new number on the account page, clear the code and verification result for that number. Keep the target account, original binding, and any still-valid proof of account control |

At `enterPhoneNumber`, the user can submit `verifyAgain` even if no code has been sent yet or the proof of account
control has expired.

When the user corrects a phone number or reaches the limit on failed code verification attempts, the backend follows the
rules for `chooseSignInMethod` during sign-in, `verifyAgain` during account control verification, and `editPhoneNumber`
when verifying a new number on the account page. Once the target account is known, the user cannot change the number
used to verify account control.

When the page reads progress, if the phone number verification result is no longer valid, the backend omits the list of
eligible accounts for that verification and any actions that depend on the result. At `selectTargetAccount`, if the
result is still valid but the [list of eligible accounts](#eligible-accounts) is empty when the user resumes the
interaction, the backend no longer offers `selectAccount`. The user can repeat verification with `verifyAgain`.

When processing an action, the backend first checks the
[interaction status, revision, and session](account-hosted-interaction.md#commit-conditions). At `resolvePhoneNumber`,
if the page submits `checkUsername` after the verification result for the sign-in number has become invalid or the
number has reached the binding limit, the backend returns `409` without advancing the interaction. The page reads
progress again without replaying the action.

`cancel` ends the interaction immediately. For `confirmRemoval`, the backend
[rechecks the conditions for unlinking](#rechecking-unlink-requests). When the user chooses to go back or change a
selection, the backend first discards the state specified in the table above and rechecks only the state that needs to
carry over to the destination step. It handles invalid state in the following order:

1. If the original binding to change or remove is no longer valid, the interaction enters `invalidated`.
2. If the verification result for the sign-in number is no longer valid, the backend follows the rules for
   `chooseSignInMethod`. Linking that number cannot continue even if the user is already verifying the target account.
3. If the phone number binding used to verify the target account, the verification result at `selectTargetAccount`, or
   the proof of account control is no longer valid, the backend follows the rules for `verifyAgain`. A known target
   account remains unchanged. Otherwise, the next verification determines the target.
4. If the verification result for the new number on the account page is no longer valid, the backend clears it. If the
   proof of account control is still valid, the backend follows the rules for `editPhoneNumber`. If the user is
   verifying account control again, the interaction advances to `enterPhoneNumber` once verification succeeds.

The backend must recheck proof of account control both when starting and when continuing verification of a new number.
If the proof becomes invalid, the backend discards any code for the new number that has not yet been verified. A
successful verification result for the new number remains usable as long as it is valid.

If the outcome of a submission is unknown, the initiating facade reads progress first and does not replay the action.
Reads, recovery, and error responses follow the
[interaction API error handling rules](account-hosted-interaction.md#error-handling). None can recover a new session
credential.

## OAuth Authorization Challenge

### OAuth client registration

The [OAuth client management APIs](account-app-integration.md#app-and-client-management) require the `accountAdmin`
permission. Before enabling Authorization Challenge, an administrator must verify
[the relationship between the integrating app and Account](../product/account-phone-sign-in-and-authorization-challenge.md#eligibility-and-scopes).

`AccountOAuthClient` includes a required boolean field, `authorizationChallengeEnabled`.
`GET /admin/account/apps/{appID}/oauth-clients` uses this model for each item in the `data` array.
`GET /admin/account/apps/{appID}/oauth-clients/{oauthClientID}` uses the same model for client details, as do the
responses to create and update requests.

If a creation request omits `authorizationChallengeEnabled`, the field defaults to `false`. If an update request omits
it, the current value stays unchanged. Setting it explicitly to `false` disables Authorization Challenge. The backend
rejects `null`.

In `AccountOAuthClient` and the creation request, `authorizationChallengeEnabled` appears between `grantTypes` and
`redirectURIs`. In the update request, it appears between `status` and `redirectURIs`. The optional `reason` field for
auditing comes last in both requests.

The admin console and backend validate OAuth client registrations against the following rules. For user authorization,
`grantTypes` must include `authorization_code` and may also include `refresh_token`. App-only access allows only
`client_credentials`.

| Purpose | `clientType` | `applicationType` | `authorizationChallengeEnabled` | `redirectURIs` |
| - | - | - | - | - |
| User authorization through hosted sign-in only | Depends on the application type | Required | `false` | At least one |
| User authorization through Authorization Challenge only | `confidential` | Omit | `true` | Empty |
| User authorization through both methods | `confidential` | `web` or `wechatMiniProgram` | `true` | At least one |
| App-only access | `confidential` | Omit | `false` | Empty |

Hosted sign-in uses the existing
[validation rules for application types, WeChat mini program AppIDs, and redirect URIs](account-facades.md#oauth-client-registration).
Only OAuth clients with a registered application type and at least one registered redirect URI can push authorization
requests through `POST /account/oauth/par`.

For clients that do not use hosted sign-in, the creation request must omit `applicationType` and
`wechatMiniProgramAppID`. It may omit `redirectURIs` or supply an empty array. The backend stores SQL `NULL` for the
application type and mini program AppID and omits both fields from responses. Both `redirectURIs` and
`redirectURIPatterns` are `[]`. These clients cannot register redirect URIs.

For example, to register an OAuth client that uses only Authorization Challenge, submit the following body to
`POST /admin/account/apps/{appID}/oauth-clients`:

```json
{
  "name": "device",
  "clientType": "confidential",
  "grantTypes": ["authorization_code", "refresh_token"],
  "authorizationChallengeEnabled": true
}
```

`PATCH /admin/account/apps/{appID}/oauth-clients/{oauthClientID}` locks the registration record, applies the submitted
changes, and validates the resulting configuration as a whole. `clientType`, `applicationType`, `grantTypes`, and
`wechatMiniProgramAppID` are immutable.

Updates follow the rules in the table above, with one exception. Administrators can
[disable Authorization Challenge](#disabling-authorization-challenge) even for an OAuth client that uses no other
method. The client can no longer initiate user authorization requests, but administrators can still update its `status`
or enable Authorization Challenge again.

[Removing a mini program redirect URI](account-facades.md#redirect-uri-validation) alone does not affect requests the
client initiated or authorization codes it obtained through Authorization Challenge.

### Starting an authorization request

The integrating app's backend calls `POST /account/oauth/authorize-challenge` over HTTPS as specified in
[Section 4.1 of the OAuth 2.0 for First-Party Applications draft](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-4.1).
Both initial and subsequent requests use an `application/x-www-form-urlencoded` body encoded in UTF-8 and authenticate
with `client_secret_basic`. On every request, Account must check the status of the app and OAuth client, verify
eligibility for Authorization Challenge, and validate the client secret. An Account session or access token cannot
replace client authentication.

The integrating app's backend generates a fresh PKCE verifier for this request and associates it with the app instance
that initiated sign-in.

[Section 5.1 of the draft](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5.1)
allows implementations to define additional parameters. Of the following initial request parameters, Account defines
`login_method` and `account_display_hint`:

| Parameter | Account requirements |
| - | - |
| `response_type` | Required. Must be `code` |
| `client_id` | Optional. If present, must exactly match the public `clientID` used for authentication |
| [`auth_session`](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5.3.1) | Required if the integrating app's backend has saved a value for the same OAuth client and app instance. Otherwise, omit it |
| `code_challenge`, `code_challenge_method` | Required. Compute the challenge using [PKCE S256](https://www.rfc-editor.org/rfc/rfc7636.html#section-4.2). The method must be `S256` |
| `scope` | Required. Account validates permissions for delegated user access using the same rules as for PAR. Separate multiple scopes with spaces and do not repeat them |
| `login_method` | Required. Only `sms_otp` (sign-in with an SMS verification code) is supported. Account does not infer the sign-in method from `login_hint` |
| `login_hint` | Required. The [phone number](#phone-numbers-and-verification-purposes) the user provided. Encode the leading `+` as `%2B` in the form body |
| `account_display_hint` | Optional. An account display hint supplied by the integrating app for use only in the SMS message containing the verification code |
| `state`, `ui_locales` | Optional. The same format checks apply as for PAR. This endpoint neither returns results through a callback nor displays a page, so it does not store or return either field |

Account reads parameters only from the request body and rejects duplicates. When parsing the initial request, the
backend treats empty values as omitted, as specified in
[RFC 6749, Section 3.1](https://www.rfc-editor.org/rfc/rfc6749.html#section-3.1). If `redirect_uri` is nonempty or the
request includes parameters for a subsequent action, the backend returns `invalid_request`.

Authorization Challenge has no default scope. If the initial request omits `scope` or the requested scope is invalid,
Account returns `invalid_scope` as specified in
[RFC 6749, Section 3.3](https://www.rfc-editor.org/rfc/rfc6749.html#section-3.3). It returns `invalid_request` if any
other required parameter is missing.

`account_display_hint` must contain 1 to 20 Unicode code points. Only Han characters, ASCII letters, digits `0` through
`9`, hyphens, and underscores are allowed. At least one character must be a Han character or an ASCII letter. The
integrating app submits only the hint itself. It must not include contact information or encourage the user to share the
verification code. If the hint is malformed or fails the SMS content check, the backend returns `invalid_request` before
sending a code.

Account does not verify that the hint corresponds to an account or use it to look up, filter, or select accounts. It
does not use the hint to populate a new profile or make authorization decisions. The backend clears
`payload.accountDisplayHint` when SMS verification succeeds or the request ends. It never includes the hint in
responses, authorization codes, or tokens.

Account uses `auth_session` in the initial request only to correlate requests from the same app instance. It does not
reuse previous verification results or account selections. The integrating app's backend must
[retain the most recent value it received](#integrating-apps) even after obtaining an authorization code. Account checks
the supplied `auth_session` before creating the authorization request or counting an SMS message against the sending
limit:

- If the original request belongs to the same OAuth client and is still in progress, Account returns `invalid_request`
  without replacing the original request
- If the value is unknown, belongs to a different client, or is [no longer valid](#expiry-and-cleanup), Account returns
  [`invalid_session`](#errors-and-recovery)

If the initial request omits `auth_session` and passes the checks above, the backend creates an authorization request
and sends a verification code. It neither consumes a PAR nor creates a hosted sign-in interaction.

### Continuing an authorization request

When user input is required, Account returns `403` with `"error": "insufficient_authorization"` as specified in
[Section 5.2 of the draft](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5.2). The
response includes `auth_session`, an opaque value the integrating app must submit unchanged, and `step`, which
identifies the input still needed.
[Section 5.3 of the draft](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5.3)
leaves the intermediate steps and their parameters to the authorization server. Account supports the following steps:

| `step` | Additional fields | Purpose |
| - | - | - |
| `verify_phone_number` | `code_expires_in`, `resend_after` | Seconds until the verification code expires and seconds until the next code can be sent |
| `select_account` | `accounts`, `can_create_account` | List of eligible accounts and whether the user can create an account. The list is empty if no accounts are eligible but the user can create one |

`code_expires_in` cannot exceed the number of seconds remaining before the request expires. It is 0 if there is no valid
verification code. `resend_after` specifies the minimum wait before resending a code. It can exceed the remaining
lifetime of the code or the request. The backend must still check that the request is valid before resending a code.

Each item in `accounts` contains `id`, `username`, `display_name`, and `avatar`. These fields have the same definitions
as in the [account summary for hosted sign-in](account-hosted-interaction.md#reading-progress), with `display_name`
corresponding to `displayName`.

Account uses the first `auth_session` it issues throughout the authorization request so the integrating app can
[read progress](#errors-and-recovery) if a subsequent response is lost. In each subsequent request, the integrating
app's backend submits only the most recent `auth_session` it received and the parameters required for the current
action. Account looks up the request by the digest of `auth_session` and the authenticated OAuth client. It does not
accept submissions from another client of the same app.

| `action` | Applicable step | Other inputs and behavior |
| - | - | - |
| Omitted | Any step in progress | Return the current progress without resending the verification code or resubmitting the previous action on the app's behalf |
| `resend_code` | `verify_phone_number` | Resend the verification code |
| `verify_phone_number` | `verify_phone_number` | Submit `verification_code`. On successful verification, proceed to `select_account` if any accounts are eligible or the user can create one. Otherwise, [end the request](#errors-and-recovery) |
| `select_account` | `select_account` | Submit the selected account's `id` as `user_id`. The backend [rechecks the account and the original binding](#eligible-accounts) |
| `create_account` | `select_account` | Submit only when account creation is allowed. If `username` is omitted, the backend assigns a username. If `display_name` is omitted, the final username becomes the display name. The new account uses the default avatar |
| `cancel` | Any step in progress | End the request, clear the verification record, and return `400` with `access_denied` |

Subsequent requests must not resubmit `login_method`, `login_hint`, `account_display_hint`, `scope`, or PKCE parameters.
To correct the phone number or hint, the integrating app's backend cancels the original request and starts a new one
with a fresh PKCE verifier.

### Request and response examples

The following examples use the same OAuth client and show only the request and response bodies. The integrating app's
backend starts an authorization request with the account display hint "林嘉":

```text
response_type=code&code_challenge=66FJfVrQ8Mcs4-hp_j-sIpHKsj72OET2irq2IoL-vIg&code_challenge_method=S256&scope=account%3Auser%3Aread&login_method=sms_otp&login_hint=%2B12025550123&account_display_hint=%E6%9E%97%E5%98%89
```

After sending the verification code, Account returns `403`:

```json
{
  "error": "insufficient_authorization",
  "auth_session": "plZ7-FM_nX4DixOcUwowLUwwqMobOYYdCFTwkGqFWss",
  "step": "verify_phone_number",
  "code_expires_in": 120,
  "resend_after": 60
}
```

Once the user provides the verification code, the integrating app's backend submits the following:

```text
auth_session=plZ7-FM_nX4DixOcUwowLUwwqMobOYYdCFTwkGqFWss&action=verify_phone_number&verification_code=0528
```

In this example, the phone number is bound to only one account. After successful verification, the user can sign in with
that account or create a new one. Account returns `403`:

```json
{
  "error": "insufficient_authorization",
  "auth_session": "plZ7-FM_nX4DixOcUwowLUwwqMobOYYdCFTwkGqFWss",
  "step": "select_account",
  "accounts": [
    {
      "id": "83",
      "username": "lin_jia",
      "display_name": "林嘉",
      "avatar": "https://avatars.example.com/jia.png"
    }
  ],
  "can_create_account": true
}
```

If the user selects the existing account, the integrating app's backend submits the following:

```text
auth_session=plZ7-FM_nX4DixOcUwowLUwwqMobOYYdCFTwkGqFWss&action=select_account&user_id=83
```

If the user chooses to create an account, specifies the username `ming_7`, and confirms the display name "小明" and the
phone number binding, the backend submits the following instead:

```text
auth_session=plZ7-FM_nX4DixOcUwowLUwwqMobOYYdCFTwkGqFWss&action=create_account&username=ming_7&display_name=%E5%B0%8F%E6%98%8E
```

### Issuing an authorization code

The backend locks the authorization request and rechecks the user's selection or
[creates an account and binds the phone number](#writing-phone-number-bindings). It then checks the
[effective permissions](account-hosted-interaction.md#user-grants-and-authorization-codes) for the account and app.
Eligibility for Authorization Challenge does not replace preauthorization, and the integrating app cannot submit an
authorization decision.

If the effective permissions cover all requested permissions, the backend reuses the active `account_app_grant` without
expanding the scope of the user grant. If preauthorization alone is sufficient to issue a code and no grant exists, the
backend creates one with an empty string for `scope`. It inserts an authorization code record with the `scope` from the
original request and returns `200` after the transaction commits:

```json
{
  "authorization_code": "szUAheSCh3fDcmX8TlOpIrUQV_AQ3VIbi0OOqUGgPy0"
}
```

If the effective permissions are insufficient or the user has revoked the grant, the backend neither creates nor
reactivates a user grant. It issues no authorization code and returns `403`:

```json
{
  "error": "consent_required"
}
```

At this endpoint, Account uses `consent_required` as defined in
[OpenID Connect Core, Section 3.1.2.6](https://openid.net/specs/openid-connect-core-1_0.html#AuthError). This error ends
the request without returning a `request_uri`. The integrating app can use one of its OAuth clients that supports hosted
sign-in to
[request authorization separately](../product/account-phone-sign-in-and-authorization-challenge.md#user-authorization)
through Account Web or Account WeChat. For the new request, the app must generate a fresh `state` and PKCE verifier and
submit a PAR. It must not reuse the previous verification result or account selection. If the app has no eligible OAuth
client, sign-in fails.

In both cases, the backend sets `consumed_at` on the request, deletes the verification record, and commits the audit
event in the same transaction as the account operation. Requiring user consent is a normal outcome. Returning `403` must
not roll back the new account or its phone number binding. If a database or audit write fails, the entire transaction
rolls back.

### Redeeming an authorization code

The integrating app's backend authenticates to `POST /account/oauth/token` using the original OAuth client. It submits
the `authorization_code` from the response as `code` and uses the PKCE verifier for this request to exchange the code
for tokens:

```text
grant_type=authorization_code&code=szUAheSCh3fDcmX8TlOpIrUQV_AQ3VIbi0OOqUGgPy0&code_verifier=2T1uwMpS2Xf0mkowJK3Cu5M4BA2idEmoFA60FmKzcnc
```

`CreateAuthorizationCodeOAuthTokenRequest` requires `grant_type`, `code`, and `code_verifier` for both types of
authorization code. The backend checks for duplicate parameters before treating empty values as omitted under
[RFC 6749, Section 3.2](https://www.rfc-editor.org/rfc/rfc6749.html#section-3.2). Because the same OAuth client can hold
both types of code, the backend uses the authorization code record to determine whether `redirect_uri` is required.

| How the code was issued | Exchange requirements |
| - | - |
| Hosted sign-in | Authenticate or identify the OAuth client according to its [original client type](account-facades.md#oauth-client-registration). `redirect_uri` is required and must exactly match the [full URI in the original authorization request](https://www.rfc-editor.org/rfc/rfc6749.html#section-4.1.3) |
| Authorization Challenge | The original client must still be eligible to use Authorization Challenge. Authenticate with `client_secret_basic` and omit `redirect_uri` as specified in [Section 6 of the draft](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-6) |

If a parameter appears more than once, a required parameter is missing, or the client supplies a nonempty `redirect_uri`
when exchanging a code issued through Authorization Challenge, the backend returns `400 invalid_request`. It returns
`400 invalid_grant` if the code is invalid, the client does not match the one that obtained the code, the redirect URI
does not match the original request, or PKCE verification fails.

The backend parses PARs and authorization codes separately. It must not relax PAR validation just because some
authorization codes have no redirect URI. During code exchange, the backend rechecks the app, OAuth client,
[PKCE verifier](https://www.rfc-editor.org/rfc/rfc7636.html#section-4.6), user grant, and effective permissions in the
same transaction that consumes the code and issues tokens. The code must not have expired, been revoked, or already been
used. If multiple requests attempt to exchange the same code concurrently, only one can commit.

The backend issues a refresh token only if the original OAuth client supports `refresh_token`. Token refresh,
revocation, and changes that narrow preauthorization follow the existing
[rules for user tokens and permission changes](account-hosted-interaction.md#user-tokens-and-permission-changes).

### Errors and recovery

OAuth error responses use `OAuthError`, not the `APIError` used by the interaction APIs. Only
`insufficient_authorization` responses include `auth_session` and `step`. OpenAPI uses `step` to distinguish the fields
required for [phone number verification and account selection](#continuing-an-authorization-request).

`POST /account/oauth/authorize-challenge` handles input errors, invalidated or expired requests, and service failures as
follows:

| Condition | HTTP status and `error` | Handling |
| - | - | - |
| Unsupported media type | `415 invalid_request` | Submit the request as form data |
| Malformed request, duplicate parameters, missing required parameters other than `scope`, invalid sign-in method or account display hint, malformed verification code, or initial request parameters mixed with a subsequent action | `400 invalid_request` | Do not send a code or advance the request |
| The action does not apply to the current step, or `user_id` is not in the original list for this round of verification | `400 invalid_request` | Stay at the current step |
| The initial request includes an `auth_session` for a request still in progress under the same OAuth client | `400 invalid_request` | Keep the original request and do not send a code |
| Client authentication fails | `401 invalid_client` | Return `WWW-Authenticate` without revealing request progress |
| The OAuth client is not authorized to use Authorization Challenge, or phone sign-in is disabled in this deployment | `400 unauthorized_client` | Reject the attempt to start or continue the request |
| The initial request omits `scope` or requests an invalid scope | `400 invalid_scope` | Do not send a code |
| `auth_session` is unknown, belongs to a different client, or has expired, or the request has ended | [`400 invalid_session`](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5.2.2.1) | Do not distinguish between these cases or return account information or an authorization result |
| The verification code is incorrect but the failure count is still below the limit, the code has expired, or SMS delivery failed | `403 insufficient_authorization` | Return `verify_phone_number` with `reason` set to `invalid_code`, `expired_code`, or `delivery_failed`, respectively |
| The specified username is malformed or already taken, or the display name is invalid | `403 insufficient_authorization` | Return `select_account` with `reason` set to `invalid_username`, `username_unavailable`, or `invalid_display_name`, respectively. Empty strings and whitespace-only values do not count as omitted. The user can correct the input and confirm again |
| The phone number has reached its binding limit by the time the user submits the account creation request, but eligible accounts remain | `403 insufficient_authorization` | Return the updated list, `"can_create_account": false`, and `"reason": "phone_number_limit_reached"` |
| This verification attempt brings the failure count to the limit, the selected account or binding is no longer valid, or no accounts are eligible and the user cannot create one | `400 access_denied` | End the request and clear the verification result |
| A rate limit is temporarily exceeded or the phone number has already reached the verification failure limit | `429 temporarily_unavailable` | Return `Retry-After` without advancing the request |
| The rate limiting service is unavailable | `503 temporarily_unavailable` | Suspend code delivery and verification without consuming the code |

The backend rechecks the eligible accounts and total number of bindings under lock when SMS verification succeeds, when
resuming `select_account`, and when processing a request to create an account. Before returning `access_denied`, the
backend sets `revoked_at` and clears the verification record in the same transaction. The original request cannot resume
even if a binding slot becomes available later.

On receiving `400 invalid_session`, the integrating app's backend clears the invalid value it submitted and handles the
error according to the request type:

- If the initial request included `auth_session` and the user is still waiting for this sign-in to complete, the backend
  may retry automatically once, omitting that field and leaving all other parameters unchanged
- The backend must not replay a subsequent request. To continue, the user must start sign-in again

If the initial response is lost, the integrating app must not retry automatically or use the phone number or the
previous sign-in's `auth_session` to read progress for this request. If a subsequent response is lost, the app can read
progress by submitting the most recent `auth_session` it received for this request without replaying the original
action. Account does not reissue an authorization code once the request has ended. If the app did not receive the code
or cannot confirm the outcome of the exchange, it follows the
[interruption handling rules for integrating apps](../product/account-hosted-interaction.md#interruption-handling-in-integrating-apps).

### Disabling Authorization Challenge

The backend disables Authorization Challenge in a transaction that holds an update lock on the OAuth client. For the
client's unfinished Authorization Challenge requests and unredeemed authorization codes marked with
`authorizationChallenge`, the backend sets `revoked_at`. It clears the associated verification records and records an
audit event in the same transaction. Enabling Authorization Challenge again does not clear the revocation timestamps.

Disabling Authorization Challenge does not affect PARs, hosted sign-in interactions, or authorization codes issued
through hosted sign-in. It does not revoke existing user grants or tokens. As long as the app and client remain enabled,
existing tokens can still be used and refreshed under the usual rules. The existing
[invalidation rules](account-app-integration.md#invalidation-scope) still apply when an app or OAuth client is disabled
or a user grant is revoked.

## Reading phone numbers and looking up phone number associations

`OAuthScope` lists the following two permissions for delegated user access immediately after `account:user:write`, in
the order shown. Both PAR and Authorization Challenge allow apps to request either permission alone or both together. An
app can include either or both in [`preAuthorizedDelegatedScopes`](account-hosted-interaction.md#management-apis), but
neither is allowed in `appOnlyScopes`.

| Permission | Endpoint | `operationId` |
| - | - | - |
| `account:phone-number:read` | `GET /account/user/phone-number` | `getAccountUserPhoneNumber` |
| `account:phone-number-association:read` | `GET /account/user/phone-number/associations` | `listAccountUserPhoneNumberAssociations` |

The integrating app sends a user access token in `Authorization: Bearer <token>`. The backend identifies the current
account solely from the token and does not accept `expectedSessionID`, a phone number, or a user ID.

`GET /account/user/phone-number` uses the [Account Web session](#reading-bindings-and-starting-operations) only when the
`Authorization` header is absent. If the header is present, the backend ignores the session cookie and does not fall
back to the session if authentication or permission checks fail. `GET /account/user/phone-number/associations` does not
accept session credentials.

In a single short, read-only `REPEATABLE READ` transaction on the primary database, the backend validates the token,
user grant, and effective permissions, reads the current account's binding, and completes the query. If the user changes
the phone number concurrently, this prevents an old token from retrieving the new number or its associations. After a
successful query, the backend updates the last-used timestamps for the token and user grant outside the read-only
transaction.

Both queries follow the [audit rules for profile access](account-app-integration.md#auditing-and-data-access).
`account_access_log.operation` distinguishes phone number reads from phone number association queries. For a user access
token, `actor_user_id` and `target_user_id` both hold the user ID associated with the token. For an app-only access
token, both are empty. The audit record contains neither the phone number nor the list of associations. The backend
returns the query result only after successfully writing the audit record.

### Reading a phone number

A successful query returns `200`. If the account has no phone number binding, the response is `{ "binding": null }`.
Otherwise, the response includes only the full phone number and the time it was bound to the account. It does not
include the deployment setting, the binding reference, or management actions. Disabling phone sign-in does not affect
reads. If the backend cannot decrypt the phone number, it returns a server error rather than treating the account as
unbound.

```json
{
  "binding": {
    "phoneNumber": "+12025550123",
    "boundAt": "2026-08-06T09:45:00Z"
  }
}
```

### Phone number associations

The backend uses `phone_number_hash` to look up
[other active bindings for the same phone number](../product/account-phone-sign-in-and-authorization-challenge.md#phone-number-associations).
It does not decrypt the number or check whether the other accounts can sign in or have granted the app access.

A successful query returns `200`. The `data` array lists the other accounts in ascending order of binding ID. Each item
contains only `userID` as a string. The array has at most two items and is not paginated. If the current account has no
phone number binding or no other account shares its phone number, `data` is an empty array. In the following example,
two other accounts share the current account's phone number:

```json
{
  "data": [
    { "userID": "84" },
    { "userID": "85" }
  ]
}
```

### Access errors

Invalid request parameters return `400`. When an integrating app calls either endpoint, authentication and permission
errors use `APIError` and include the [`WWW-Authenticate`](https://www.rfc-editor.org/rfc/rfc6750.html#section-3.1)
response header:

- If no credentials are supplied, the backend returns `401` with `WWW-Authenticate` set to `Bearer`
- If the token is invalid, the backend returns `401` with `error` set to `invalid_token` in the header
- If the token is valid but is for app-only access or lacks the required permission, the backend returns `403`. In the
  header, `error` is `insufficient_scope` and `scope` is the single permission required by the endpoint

## Transactions and concurrency control

### Lock order

The backend uses short read-only `REPEATABLE READ` transactions on the primary database to read bindings and hosted
interaction progress. Write transactions and requests to resume Authorization Challenge use `READ COMMITTED` and follow
the [interaction lock order](account-hosted-interaction.md#reads-and-lock-order):

1. App and OAuth client. Recheck registration status and client credentials after acquiring the locks
2. Facade binding, interaction, and authentication attempt, or the current Authorization Challenge request
3. Phone number verification records for the operation and the phone numbers involved
4. Accounts, phone number bindings, third-party account bindings, source records, password credentials, and sessions
5. User grants, authorization codes, and tokens

Lock only the records involved in the operation. Although Authorization Challenge requests and authorization codes share
a table, the request record serializes user input and must be locked before the account. Code redemption does not read
the request record.

Locking only the binding rows returned by a query is insufficient because a number may have no bindings yet. The backend
uses the PostgreSQL
[transaction-level advisory lock](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS)
`pg_advisory_xact_lock(integer, integer)`. The first key is a namespace reserved for phone numbers. The second is the
first four bytes of the phone number digest interpreted as a signed big-endian integer. Operations on numbers with the
same lock key run serially. Queries always use the full digest.

When changing a phone number, lock both the original and new numbers. Deduplicate lock keys and acquire them in
ascending order. Lock records of the same type in ascending ID order. After acquiring the number lock, use a
[new query](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED) to count bindings. Do not
use a count obtained before waiting for the lock. If the locks acquired based on a preliminary read are insufficient,
roll back and reacquire all required locks in order rather than acquiring missing locks in reverse order.

### Commit conditions

Hosted sign-in follows the [interaction commit conditions](account-hosted-interaction.md#commit-conditions). A mismatch
in `session_version` or session ID prevents the commit even if the new session belongs to the same account.
Authorization Challenge requires that the request belong to the original OAuth client, still be in progress, and match
the expected step.

When committing an account operation, the backend must check under lock that the account is still available for sign-in,
the bindings and credentials used to sign in or prove account control are still valid, and the corresponding sign-in
methods are still enabled. The method being unlinked need not itself be enabled. Once hosted sign-in completes,
subsequent authorization uses the current session and authorization conditions without rechecking the phone number
binding used to sign in.

After acquiring the required locks, the backend uses `clock_timestamp()` to check the expiry of the request, code,
verification result, and proof. When committing an operation, it must update the owning request only if the records the
operation relies on are still valid and unconsumed. If the update matches no row, roll back the writes without replaying
the operation. When recording an expiry error or returning to an earlier step, verify that the invalid record still
belongs to the current round even if it has expired.

When an account operation takes effect, the backend consumes the required verification results and proof and advances
the interaction or ends the authorization request in the same transaction. If account selection and creation are
submitted concurrently for the same request, at most one can take effect. Cancellation of an Authorization Challenge
request and submission of an account operation cannot both take effect either.

### Writing phone number bindings

All paths that add, replace, or delete a phone number binding must hold the number lock and the account row lock. For a
new account, no account row exists before insertion. The backend locks the number and checks capacity before creating
the account.

| Operation | Order within the transaction |
| - | - |
| Create an account | Check that the number has fewer than three bindings, create the account, and insert the initial binding |
| Link to an existing account | Check the target account's binding first. Reuse a binding to the same number even if the number has reached its limit. Reject a binding to a different number. If there is no binding, check capacity and insert the binding |
| Change a phone number | Check the original binding ID and account, verify that the new number is different and has capacity, then delete the original binding and insert the new one |
| Unlink a phone number | Recheck the binding to remove and all bindings to retain before deleting the original binding |

Account creation follows the existing rules for
[username and display name validation and default avatar generation and upload](account-hosted-interaction.md#account-creation).
The backend does not use the phone number or its digest to generate usernames, username suggestions, or avatar seeds. It
prepares the default avatar outside the transaction. If the upload fails, it does not create the account. Within the
transaction, the backend sets a savepoint, calls `AccountUserService.CreateUser`, and writes the binding. If an insert
violates a uniqueness constraint, the backend first rolls back to the savepoint so that no unlinked account remains.

If only the username conflicts, hosted sign-in returns `"fieldErrors": { "username": "unavailable" }` and the page
preserves the other inputs. With Authorization Challenge, the backend returns
[`username_unavailable`](#errors-and-recovery) for a user-specified username. If the backend assigned the username, it
generates another and retries. If the user did not specify a display name, the backend updates the default display name
on each retry.

When linking a phone number to an existing account, the backend checks the binding conditions before entering
`confirmLink` and again when the user confirms. Reusing an existing binding does not generate another binding creation
event. If the target account already has a different number, the outcome depends on where the operation started:

- During sign-in, follow `chooseResolution` to clear the target and proof, retain the verification result for the
  sign-in number if still valid, and set `resultCode` to `accountHasDifferentPhoneNumber`
- When adding a binding from the account page, move the interaction to `invalidated`

If a new binding is needed but the number has reached its limit, do not create an account or remove the original
binding. Hosted sign-in handles this as follows:

- During sign-in, return to `resolvePhoneNumber` and recompute the allowed actions without adding accounts to the
  original list. If linking has started, also clear the target and proof
- On the account page, follow `editPhoneNumber` and ask the user for another number. Proof of account control remains
  usable if still valid

Authorization Challenge returns the next step or ends the request based on
[eligible accounts and remaining capacity](#errors-and-recovery).

### Rechecking unlink requests

Changes to phone number bindings and third-party account bindings share the lock on the account's `user` row. When a
user unlinks a sign-in method, the backend excludes the binding to remove and checks all remaining bindings at the start
of the operation, after proof of account control, and on confirmation. Each valid binding whose sign-in method is
enabled counts once, even if multiple bindings use the same provider. Source records, admin-managed passwords, and
sessions do not count. Whether the current facade can start authentication does not affect the count.

After the user proves account control, the backend marks the interaction as `invalidated` if unlinking is no longer
allowed. Otherwise, it saves the type, binding ID, enabled status, and display information for the binding to remove and
each binding to retain in `removal`. On submission of `confirmRemoval`, the backend proceeds in this order:

1. If the original binding is invalid, no longer belongs to the target account, or no available method would remain,
   move the interaction to `invalidated` without deleting the binding.
2. If the proof of account control is invalid, clear the proof and confirmation list and require the user to
   authenticate again.
3. Compare each binding to retain and its enabled status by binding type and ID. Even if the count is unchanged, any
   change to a binding or its status requires updating the list, incrementing the revision, retaining valid proof, and
   asking the user to confirm again. Changes to display names and avatars do not affect the comparison.
4. If the checks pass, delete the selected binding. For a third-party account, delete the binding's source records
   first.

### Binding changes and credential invalidation

When a phone number binding is added, replaced, or removed on an existing account, the backend invalidates the
[affected authorization codes and tokens](../product/account-phone-sign-in-and-authorization-challenge.md#effects-of-binding-changes-on-authorization-codes-and-tokens)
in the same transaction:

1. While holding the account row lock, lock the account's active `account_app_grant` records across all apps in
   ascending ID order. Credentials issued based on preauthorization alone can also include
   [phone number scopes](#reading-phone-numbers-and-looking-up-phone-number-associations), so do not filter by the grant
   record's `scope`.
2. After acquiring the grant locks, look up unredeemed authorization codes, user access tokens, and refresh tokens by
   `grant_id`, including access tokens created by administrators. Split each code's `payload.scope` and each token's
   `scope` on spaces and match individual scopes against `account:phone-number:read` and
   `account:phone-number-association:read`.
3. Set `revoked_at` on each unrevoked credential containing either scope. Do not change `consumed_at` or the user grant
   record.

Reusing a binding or failing to change it does not invalidate credentials. Even within a token family, each token is
evaluated against its own scopes. For example, if a refresh token includes the association scope but an access token
obtained with it includes only `account:user:read`, the access token remains usable after the number changes.

Before issuing an authorization code with either phone number scope, the backend locks the account and then finds or
creates the user grant. When redeeming a code, refreshing tokens, or creating a user access token as an administrator,
the backend uses the existing [update lock on the user grant](account-app-integration.md#lock-order) and rechecks the
credentials and grant after acquiring it.

If issuance commits first, the binding change transaction must check the newly issued codes and tokens. If the binding
change commits first, newly issued authorization codes apply to the new binding state.

Account returns `400 invalid_grant` when a client tries to exchange an invalidated authorization code or refresh token
for tokens. If the original client resubmits a consumed refresh token, the
[refresh token reuse rules](account-app-integration.md#user-authorization) still revoke the entire token family even if
a phone number change has already revoked that token.

### Session changes

Hosted sign-in commits the account operation, session changes, interaction progress, and audit records together. When
users sign in with a phone number while signed out, Account creates a session. When they sign in to another account, it
revokes the original session and creates one for the target account. When they sign in to the current account, it
rotates the session only if a binding is added and keeps the session if the same binding is reused.

Adding a binding or changing the number on the account page rotates the current session. Unlinking keeps it. Other
sessions are unaffected. Choosing or creating an account through Authorization Challenge neither reads nor changes any
facade's session.

The backend [delivers new session credentials](account-facades.md#session-changes) to the initiating facade only after
the commit succeeds. In an `authorize` interaction, the facade then submits `continueToApp` or the user's consent
decision separately. Denial of access, interrupted authorization, and failure to receive session credentials do not roll
back the account operation.

## Expiry and cleanup

The backend configures the following lifetimes with these initial values:

| Object | Lifetime | Starts at |
| - | - | - |
| Authorization Challenge request | 10 minutes | Start of the authorization request |
| SMS verification code | 2 minutes | `created_at` of the verification record for this round |
| Phone number verification result | 5 minutes | Successful verification |
| Proof of account control | 5 minutes | Successful authentication for proof of control |
| Authorization code | 5 minutes | Code issuance |

Hosted interactions retain the existing
[interaction lifetime and result retention period](account-hosted-interaction.md#expiry-and-cleanup). SMS verification
codes, verification results, and proof must expire no later than the owning interaction or authorization request.
Reading progress, navigating back, and resending a code do not extend the request lifetime.

After SMS verification, the Authorization Challenge request expires at the earlier of its original expiry and the
verification result's expiry. Authorization codes expire independently. Redemption does not require the original request
to remain valid.

An `auth_session` becomes invalid when the authorization request ends, is revoked, or expires. The backend deletes
related verification records when the account operation completes or the request ends. Periodic cleanup acquires locks
in batches by owning request, deletes verification records first, and then removes expired interactions and
authorization requests. Cleanup delays must not extend credential lifetimes.

## Frontend and integrating apps

### Account Web and Account WeChat

Both facades offer the operations listed in `actions`. When the page reloads or returns to the foreground, the facade
reads progress using the original interaction handle and restores the prompts using the masked number and times in the
response. It does not restore the verification code.

At `resolvePhoneNumber`, the page does not infer whether creation or linking is available from the number of eligible
accounts. At `proveAccountControl`, the page reports that the target account cannot be verified only if `authenticate`,
`proveWithPassword`, and `sendPhoneCode` are all unavailable.

When creating an account with a phone number, the page prefills the username and display name with
`profileSuggestion.username` and follows the
[display name update rules for the creation form](account-hosted-interaction.md#account-web). Neither field may be empty
when submitting `createAccount`.

Before a user confirms account creation with a phone number or links or changes a number on an existing account, the
page must explain the
[effects of linking a phone number](../product/account-phone-sign-in-and-authorization-challenge.md#phone-numbers-and-accounts).
During sign-in, the page follows the [sign-in page display rules](account-hosted-interaction.md#account-web) to identify
the account the user will sign in to after creation or linking. If the operation will switch accounts, the page must
also show `currentAccount`. The user must explicitly submit both account selections and linking confirmations.

When Account WeChat receives a `sessionToken`, it saves the credential before continuing authorization under the
[original calling relationship](account-facades.md#restoring-the-original-calling-relationship). If the backend issues a
new session credential but Account Web or Account WeChat fails to receive or save it, the user must sign in again.

The consent page lists all requested permissions. It displays `account:phone-number:read` as "View your full phone
number and when you linked it" and `account:phone-number-association:read` as "View the user IDs of other accounts that
share your phone number".

Account Web shows the full phone number only on the account page. It clears the full number when entering an
interaction. On return, it reloads both types of bindings using the current session and discards responses to queries
started before leaving the page. If a binding query or a request to start a change returns `409`, the page discards data
and late responses from the previous session, queries the session again, and reloads the profile and both types of
bindings without automatically retrying the change. On `401`, it clears the previous account's profile and binding
information.

### Admin console

When configuring app permissions, the admin console lists reading phone numbers and looking up phone number associations
as separate options only under preauthorization for delegated user access. The existing
[requirements for explaining permission changes](account-hosted-interaction.md#admin-console) apply.

During OAuth client registration, the console uses `grantTypes` to distinguish user authorization from app-only access.
When creating a client for user authorization, it collects the application type and callback configuration only if the
client uses hosted sign-in. Only confidential clients that support the authorization code flow can enable Authorization
Challenge. When editing a client, the console submits the setting and client status independently. It does not disable
the client to turn off Authorization Challenge.

### Integrating apps

The integrating app's backend stores `auth_session` separately for each Account deployment, OAuth client, and app
instance. It replaces the previous value when it receives a new one and clears the instance's saved value when the user
signs out of the app. The app must not rely on the
[lifetime of `auth_session`](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-9.6.2)
to determine whether authorization can continue.

The integrating app's backend submits resend and verification operations serially for each sign-in request. If
[reading progress](#errors-and-recovery) after a timeout still returns `verify_phone_number`, that does not establish
that the previous operation had no effect. If the backend cannot determine which round of verification is current, it
must cancel the original request and have the user restart sign-in to avoid submitting a previous round's code in a new
round.

When processing a response, the backend must check the current operation, sign-in request, and saved `auth_session`,
update progress, replace or clear the saved value as indicated by the response, and decide whether to
[retry](#errors-and-recovery), all in one atomic operation. A late response must not overwrite newer progress. If the
sign-in request has been canceled or superseded or the saved value has changed, the backend neither modifies the value
nor retries.

The backend associates the PKCE verifier and list of eligible accounts with the sign-in request. It provides only the
information and actions needed at the current step to the app instance that started sign-in. It does not send the client
secret, `auth_session`, PKCE verifier, or authorization code to the frontend or device.

For each entry in `accounts`, the app can match the `id` to an existing product profile to help the user recognize the
account. If the user specified a username in advance, the app can check it against the first list it receives. The app
must not infer the user's choice from a display name, pronunciation, or the presence of only one account in the list.

Before submitting `user_id`, the backend must verify that the user's choice belongs to this sign-in request and that the
selected user ID is still in the list. When resuming, it must not switch to another account based on a username.

Before creating an account, the app must explain the
[profile defaults](../product/account-phone-sign-in-and-authorization-challenge.md#creating-an-account-1) and the
[effects of linking a phone number](../product/account-phone-sign-in-and-authorization-challenge.md#phone-numbers-and-accounts)
and let the user review the profile and confirm creation and linking.

The app keeps the list of eligible accounts only while waiting for the user to choose or create an account. It clears
the list immediately when it ends sign-in or learns that the authorization request has ended. It does not carry the
user's choice over to a new request.

Following the [mini program sign-in request handling rules](account-facades.md#correlating-requests-and-callbacks), the
backend atomically moves the sign-in request from waiting for a result to redeeming the code. Only the instance that
successfully updates the request submits the authorization code. The backend clears the PKCE verifier as soon as
redemption is no longer needed.

The backend must verify the association between the sign-in request and app instance and save the sign-in result in one
atomic operation. A user ID alone cannot establish sign-in. If the request has been canceled or superseded or has
expired, the backend must revoke the tokens obtained from the exchange and must not establish or replace product sign-in
state.

When the user cancels sign-in, restarts sign-in, or signs out of the app, the backend first stops accepting results from
the original request and then uses that request's `auth_session` to cancel any pending authorization request. If the
original request's `auth_session` arrives later, the backend uses it only to cancel that request and does not save it
for the current instance. If the value never arrives, the original request expires on its own.

If the outcome of cancellation is unknown, the backend reads progress using the original `auth_session`. If the request
is still in progress, the backend must cancel it or wait for it to become invalid. It must not omit the saved value to
start a separate authorization request.

## Request protection and auditing

Hosted sign-in follows the existing rules for
[request origin checks and sensitive page protection](account-hosted-interaction.md#request-protection-and-observability).
Responses to binding queries, phone number association queries, interaction requests, and OAuth requests set
`Cache-Control: no-store`. OAuth responses also set `Pragma: no-cache`.

Phone numbers and verification codes collected through Authorization Challenge are only for the current authorization
request. The integrating app must not store or echo verification codes. To use phone numbers or phone number
associations in the product, the app must
[query them separately with the appropriate scopes](#reading-phone-numbers-and-looking-up-phone-number-associations).
The SMS service receives only the number, code, and template parameters needed to send the message.

Proxies, Account, and integrating apps do not log raw request bodies, full phone numbers, verification codes, account
display hints, eligible account profiles, lists of phone number associations, `auth_session`, client credentials,
authorization codes, or tokens. The same restrictions apply to error reports, voice transcripts, analytics events, and
traces. The backend handles SMS service errors by category without forwarding raw responses.

The backend uses `internal/audit` to write to `admin_audit_log`. Hosted sign-in follows the
[interaction audit rules](account-hosted-interaction.md#sessions-and-auditing). Phone number changes record the purpose,
target account, binding IDs before and after the change, and outcome. Authorization Challenge uses `account.auth-flow`
as the resource type and the request record ID as the resource ID, associating the app, OAuth client, target account,
and authorization outcome with the event. If account creation succeeds but user consent is still required, record
successful creation and the reason no authorization code was issued separately.

When Authorization Challenge is enabled or disabled, the admin audit records the previous value, new value, and
operator. Code delivery failures, verification failures, and rate limit violations are classified as security events.
Track message counts, verification counts, completed authorizations, and latency by purpose and outcome. Do not use
phone numbers, accounts, or request identifiers as metric labels.

## Migration and rollout

### Database and integration configuration

1. After [migrating facade bindings and interaction tables](account-facades.md#migration-and-rollout), pause OAuth
   client creation. In one transaction, create the phone number binding and verification tables and add
   `account_interaction.original_phone_binding_id` and `account_oauth_client.authorization_challenge_enabled`. Backfill
   the setting with `false` for existing clients before making it `NOT NULL`. Do not set a database default.
2. Update OpenAPI, the backend, and callers together according to the
   [API boundaries](../product/account-phone-sign-in-and-authorization-challenge.md#api-boundaries). Resume OAuth client
   creation once all instances explicitly write the setting. Do not infer phone numbers for existing accounts from
   third-party profiles. Existing authorization codes still require their original redirect URIs for redemption.
3. Make the scopes for reading phone numbers and looking up phone number associations available only after every
   instance supports [binding changes and credential invalidation](#binding-changes-and-credential-invalidation).
4. Confirm that all facades support the new interaction steps and unlinking rules. Check the SMS templates with and
   without hints, supported phone number ranges, keys, and shared rate limit configuration before enabling phone
   sign-in. Administrators approve OAuth clients for Authorization Challenge and configure app preauthorization
   separately.

### Disabling phone sign-in

The `internal/config` package defines `AccountConfig`, which the backend uses to enable or disable phone sign-in across
the deployment. During the transition, pause affected interactions, verification, and binding operations. Wait for
requests accepted by all instances to finish, including transactions that check phone numbers to decide whether a
third-party account can be unlinked. Instances with different settings must not serve requests concurrently.

For a planned shutdown of phone sign-in, once those requests finish, check every account with a linked phone number to
ensure it has another available sign-in method. Disabled third-party sign-in methods do not count.

When disabling phone sign-in, handle pending requests as follows. Clear the corresponding verification records and
increment the revisions of affected interactions before resuming service with a consistent configuration:

1. End pending Authorization Challenge requests. Previously issued authorization codes remain redeemable under the
   original rules.
2. For interactions that have not completed phone sign-in, follow `chooseSignInMethod` to return to `signIn` and end the
   corresponding authentication attempts. Do not roll back interactions that have completed sign-in and reached
   authorization.
3. Invalidate operations to link or change a phone number from the account page. For other operations, invalidate SMS
   authentication for proof of account control and any resulting proof, and return as specified by `verifyAgain`.

Existing bindings remain queryable. Users who meet the [requirements for unlinking](#rechecking-unlink-requests) can
prove account control by another method and unlink the number. Re-enabling phone sign-in does not restore old codes,
verification results, or proof.

### Key management

All instances in a deployment share the same keys for phone number lookup, phone number encryption, and verification
code validation. Existing bindings must remain decryptable after phone sign-in is disabled so that phone number reads
and unlinking confirmation still work.

When rotating a phone number lookup or encryption key, pause affected reads and writes and clear pending verifications
according to the [rules for disabling phone sign-in](#disabling-phone-sign-in). Decrypt existing bindings with the
original key, recompute digests and re-encrypt under the new configuration, and preserve binding IDs. When changing the
lookup key, wait for the original rate limit window to close before counting against the new digests. Resume service
only after checking that the set of bindings for each number is unchanged and all instances use the same configuration.

## Verification

| Area | Key cases |
| - | - |
| Phone number verification | Number normalization, four digits with leading zeros, expired and malformed codes excluded from failure counts, resending invalidates the previous code without resetting failures, concurrent resend and verification, late delivery results, and no list after expiry or cancellation. After three failures for the same number across facades and purposes, only the verification that reached the limit ends. Other send and verification requests return `429` |
| Account selection | Zero to three bindings, temporarily unavailable accounts still count toward the limit, duplicate display names, explicit selection even with one account, and recovery excludes invalid original bindings without adding newly linked accounts. Lists and choices are not shared across requests, purposes, or verification rounds. Reject user IDs outside the list. Linking the same number to the same account again requires fresh verification |
| Account creation | Checking a username with an invalid verification result or no remaining capacity returns `409` without advancing the interaction. The hosted display name follows the username until edited. Authorization Challenge accepts omission of either or both names. Regenerate conflicting assigned usernames and update the default display name, preserve user-specified display names, and allow corrections for taken usernames or invalid profiles |
| Sign-in and linking | Choosing an existing account, concurrent creation of the same binding at capacity, a different number linked to the target before confirmation, and session changes when signing in to the current or another account |
| Proof of account control | Only a phone number is available, separate verification of the original and new numbers, rejection of a supplied number for a known target, expiry before target selection, expiry of new number verification and proof in either order, correcting the new number after proof expires, and returning to change the target after proof becomes invalid |
| Assisted authentication | The assisting facade explains the operation's purpose. The initiating facade shows the third-party account used for authentication only when entering a new number or confirming the operation. Users can authenticate again before a code is sent. Reading progress after proof becomes invalid no longer returns the identity used for authentication |
| Binding management | On a session ID mismatch when querying or adding a binding, reload the session and bindings without retrying the change automatically. Old references become invalid after session rotation or relinking. Cover contention for the last slot, failed changes preserving the original binding, concurrent unlinking of a phone number and a third-party account, simultaneous invalidation of proof and remaining bindings, and changes to bindings or availability without a change in count |
| OAuth clients | Registration combinations on creation and update, omission and explicit disabling of the setting, status updates after disabling the only sign-in entry point, client credential rotation, and no permissions granted by enabling access |
| `auth_session` | Isolation by deployment, client, and app instance. Use the original value to read progress after a lost list response and check the original request after uncertain cancellation. The app backend replaces the stored value on receipt of a new one and clears it on sign-out. Reject duplicate starts without sending a code while the original request is in progress. Retain the value after code issuance without resuming the request. Only an initial request can retry automatically once after invalidation. Late responses after cancellation or replacement cannot overwrite newer values |
| Initial request | Missing or empty `scope`, repeated scopes, or scopes outside the allowed set return `invalid_scope`. Repeated parameters or a missing, empty, or invalid `login_method` return `invalid_request`. No code is sent in any of these cases |
| Account display hint | Use the standard template for an omitted or empty hint. Do not send a code for an invalid hint. Reuse the original hint on resend and reject changes in subsequent requests. Even a hint matching a username does not affect eligibility, selection, or the profile used for creation |
| Subsequent requests | Reject mixing initial parameters with subsequent actions. Cover recovery without sending a code, expiry before resending becomes available, an uncertain verification round after a timeout, concurrent selection and creation, cancellation racing with submission, capacity exhausted before submission, preauthorization and revocation, and retention of a newly created account when permissions are insufficient |
| Scopes | The two phone number scopes can be preauthorized separately but not configured for app-only access. Both flows accept individual or combined delegated scopes and reject app-only scopes. If effective permissions cover only part of the request, Authorization Challenge returns `consent_required` instead of issuing a code with reduced scope |
| Authorization codes and tokens | Both kinds of codes for one OAuth client, equivalent handling of omitted and empty redirect URIs, duplicate or unexpected redirect URIs, PKCE mismatch, concurrent redemption, no restoration of previous requests or codes on re-enabling Authorization Challenge, and no effect on other facades or issued tokens |
| Reading phone numbers | Response fields for sessions and tokens, no binding, disabled phone sign-in, decryption failure, only masked numbers during interactions, and no restoration of a previous number by late responses |
| Phone number associations | No binding, exclusion of the current account, other accounts temporarily unavailable for sign-in, disabled phone sign-in, and only user IDs of other accounts returned |
| Delegated queries | Profile, phone number, and association scopes cannot substitute for one another. Reject app-only access tokens and never fall back to a session for an invalid token. Concurrent queries and number changes cannot read across bindings. Return no data if writing the access audit record fails |
| Binding changes and credential invalidation | Adding, changing, unlinking, and relinking the same number invalidate credentials with either phone number scope across apps. Cover grants with empty scopes, different scopes in the same token family, resubmission of a consumed refresh token, and concurrent issuance and refresh. Reusing a binding, a failed change, or changes on other accounts do not invalidate the current account's credentials |
| Interruptions and data protection | Old operations become invalid after session rotation, lost authorization responses, tokens received after cancellation, cancellation racing with saving sign-in results, rollback on audit failure, and no sensitive data in logs or monitoring |
| Deployment changes | Accepted unlink requests complete under the original configuration. Check other sign-in methods before disabling phone sign-in. Queries and unlinking remain available afterward, issued codes remain redeemable, re-enabling does not restore proof, and key rotation preserves bindings |
