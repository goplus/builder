# XBuilder Account 手机号登录与 OAuth Authorization Challenge 技术设计

XBuilder Account 在统一登录入口和 OAuth Authorization Challenge 中共用手机号验证、账号选择和账号创建逻辑。统一登录入口通过交互接口提交账号操作并管理 Account session。使用 Authorization Challenge 时，接入 app 后端直接请求授权码，Account 不读取、创建或更改 Account session。

本文档定义 [XBuilder Account 手机号登录与 OAuth Authorization Challenge](../product/account-phone-sign-in-and-authorization-challenge.zh.md) 的数据模型、接口、事务和接入方式。交互与授权处理见 [XBuilder Account hosted interaction 技术设计](account-hosted-interaction.zh.md)，入口绑定与回调见 [XBuilder Account facades 技术设计](account-facades.zh.md)。完整 OpenAPI 契约由 [`docs/openapi.yaml`](../openapi.yaml) 定义，并随接口实现与前端接入同步更新。

## 实现结构

### 后端

Account 后端位于 [goplus/builder-backend](https://github.com/goplus/builder-backend)。`InteractionService` 处理统一登录入口的交互，`AuthorizationChallengeService` 处理接入 app 直接提交的授权请求。两者调用同一个 `PhoneVerificationService`，在各自的事务中保存验证结果和请求进度。

| 模块 | 职责 |
| - | - |
| `cmd/xbuilder-backend` | 注册路由，校验请求来源和凭证，解析 JSON 或 OAuth 表单 |
| `internal/controller` | 按交互操作或 OAuth 请求校验输入，组装响应并映射错误 |
| `internal/account` | 管理验证进度，调用短信服务，处理账号、会话和授权变更，查询手机号绑定与同号账号关联 |
| `internal/model` | 定义手机号绑定、验证记录、交互和授权流程的持久化模型 |
| `internal/audit` | 在账号、授权或接入配置变更所在的事务中记录审计事件 |

### 前端

[goplus/builder](https://github.com/goplus/builder) 中的统一登录入口和管理台分别使用交互接口和管理接口。

| 模块 | 职责 |
| - | - |
| `gui/src/apps/account` | 在 Account Web 处理手机号登录、账号控制权验证和登录方式管理 |
| `gui/src/apis/account` | 封装交互请求和当前账号的绑定查询 |
| `miniprogram/pages/account/index` | 在 Account WeChat 的授权交互中处理手机号登录和账号控制权验证 |
| `miniprogram/pages/account/verify` | 协助 Account Web 验证账号控制权时，说明绑定、更换或解绑手机号的用途 |
| `gui/src/apps/xbuilder/pages/admin` | 配置 app 的预授权范围，按接入方式校验 OAuth client 配置并管理 Authorization Challenge 的接入资格 |
| `gui/src/apis/admin/account.ts` | 封装 app 和 OAuth client 的管理请求 |

## 数据模型

新增表沿用[交互数据模型](account-hosted-interaction.zh.md#数据模型)的主键、时间戳、可空列和枚举约定。以下各表省略 `model.Model` 的 `id`、`created_at` 和 `updated_at`，未标记可空的列均为 `NOT NULL`。

### 手机号绑定

`account_user_phone_number` 的每条记录表示一个账号与一个手机号的有效绑定。

| 字段 | PostgreSQL 类型 | 含义 |
| - | - | - |
| `user_id` | `bigint` | 绑定的账号，引用 `user.id` |
| `phone_number_hash` | `bytea` | 用于查找同一号码全部绑定的带密钥摘要 |
| `phone_number_ciphertext` | `bytea` | 用于发送短信、展示脱敏号码和读取完整手机号的密文 |

`user_id` 的唯一索引保证每个账号最多绑定一个手机号。`(phone_number_hash, id)` 索引用于按绑定 ID 升序查询同一号码的全部绑定。[新增绑定](#写入手机号绑定)时按号码串行检查数量，不按 app 或 OAuth client 分别计数。

解绑时删除绑定记录。更换手机号时，在同一事务中删除原绑定并插入新绑定，不原地更新号码。重新绑定同一号码也会生成新的绑定 ID。

### 交互与授权请求

统一登录入口使用 [`account_interaction`](account-hosted-interaction.zh.md#交互) 保存手机号登录和管理操作的进度。仅更换手机号时，`original_phone_binding_id`（`bigint`，可空）记录发起操作时的原绑定 ID。解绑手机号和第三方账号共用 `removal`，选定项和保留项均按绑定类型和绑定 ID 区分。原绑定可能已被删除，这些 ID 不设置外键。

`account_oauth_client` 的 `authorization_challenge_enabled`（`boolean NOT NULL`）记录该 OAuth client 是否获准使用 Authorization Challenge。启用条件见 [OAuth client 登记](#oauth-client-登记)。

`account_auth_flow` 除 PAR 外还保存以下两类记录，均按[授权流程状态](account-app-integration.zh.md#授权流程状态)关联 app 和 OAuth client。

| `flow_type` | `handle_hash` | `payload` |
| - | - | - |
| `3`，`authorizationChallenge` | `auth_session` 的摘要 | 请求的 `scope`、`codeChallenge`、`codeChallengeMethod`、可选的 `accountDisplayHint` 和当前步骤 |
| `2`，`authorizationCode` | 授权码的摘要 | 原请求的 `scope`、`codeChallenge`、`codeChallengeMethod` 和签发方式对应的字段 |

后端用 `GenerateOpaqueSecret` 分别生成 `auth_session` 和授权码，使用 `HashOpaqueSecret` 计算摘要。请求记录的 `user_id` 和 `grant_id` 为空。签发授权码时另建记录，关联选定的账号和用户授权。

通过 Authorization Challenge 签发的授权码在 `payload` 中记录 `"authorizationChallenge": true`，不含 `redirectURI`。统一登录入口签发的授权码记录完整的 `redirectURI`，不含该标记。同时出现这两个字段、两个字段均缺失或字段值无效时，后端拒绝兑换。

### 手机号验证记录

`account_phone_verification` 的每条记录对应一次发码及其验证结果。

| 字段 | PostgreSQL 类型 | 含义 |
| - | - | - |
| `interaction_id` | `bigint`，可空 | 统一登录入口的交互，引用 `account_interaction.id` |
| `auth_flow_id` | `bigint`，可空 | Authorization Challenge 请求，引用 `account_auth_flow.id` |
| `purpose` | `smallint` | 登录、验证账号控制权或验证新号码 |
| `phone_number_hash`、`phone_number_ciphertext` | `bytea` | 待验证号码的摘要和密文 |
| `phone_binding_id` | `bigint`，可空 | 目标账号已确定时用于验证控制权的手机号绑定 ID。原绑定可能已被删除，不设置外键 |
| `code_mac` | `bytea`，可空 | 当前验证码的校验值，验证码失效或验证通过后清空 |
| `verified_at` | `timestamptz`，可空 | 验证通过时间 |
| `candidates` | `jsonb`，可空 | 验证通过时确定的[可选账号](#可选账号)列表 |
| `expires_at` | `timestamptz` | 当前验证码或验证结果的过期时间 |

后端只填写 `interaction_id` 和 `auth_flow_id` 中的一项，分别为 `(interaction_id, purpose)` 和 `(auth_flow_id, purpose)` 建立唯一索引。同一交互可以保留不同用途的验证记录。例如，用户更换手机号时，验证原号码用于证明账号控制权，验证新号码用于确认更换。

## 手机号验证

### 号码与用途

接口使用带国家或地区代码的 [E.164](https://www.itu.int/rec/T-REC-E.164/en) 号码，格式为 `+` 后跟不超过 15 位十进制数字，首位不能是 0。输入端根据用户选择的国家或地区转换本地号码。后端只接受规范格式，并按部署配置校验短信服务支持的号码范围，不根据 IP 地址推断区号。

后端对规范号码计算 [HMAC-SHA-256](https://pkg.go.dev/crypto/hmac)，用摘要查询绑定、限制请求频率和[锁定号码](#锁顺序)。号码使用 [AES-GCM](https://pkg.go.dev/crypto/cipher#NewGCMWithRandomNonce) 加密，以号码摘要作为附加认证数据。号码查询、号码加密和验证码校验分别使用独立密钥。交互响应只返回脱敏号码，例如 `+1 *** *** 0123`。只有 [`GET /account/user/phone-number`](#读取手机号与查询同号账号关联) 返回完整手机号。

后端根据请求来源和当前操作确定验证用途，不接受调用方指定用途。Authorization Challenge 只允许 `signIn`。

| `purpose` | 号码来源 | 验证结果 |
| - | - | - |
| `signIn` | 用户输入 | 确定可选账号，允许按[登录条件](../product/account-phone-sign-in-and-authorization-challenge.zh.md#登录时的可选操作)选择或创建账号。仅统一登录入口支持绑定已有账号 |
| `proveAccountControl` | 目标已确定时读取其绑定，否则由用户输入 | 只为目标账号生成控制权证明，目标未确定时须先选择账号 |
| `verifyNewPhoneNumber` | 在账号页面绑定或更换手机号时由用户输入 | 只用于确认本次绑定或更换 |

用手机号验证已确定的目标账号时，后端只向该账号绑定的号码发码。校验验证码和使用证明时都须按 `phone_binding_id` 复核该绑定仍属于目标账号。

### 发送与重发

后端使用 [`crypto/rand`](https://pkg.go.dev/crypto/rand#Int) 在 `0000` 至 `9999` 之间均匀生成四位数字验证码，保留前导零。四位验证码不满足 [NIST SP 800-63B-4 第 3.1.3.2 节](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/)规定的最低长度（六位十进制数字）。

1. 后端核对请求归属、步骤和输入，按来源限流。发码时不根据用户输入的号码判断是否已绑定或是否还有名额。
2. 按[锁顺序](#锁顺序)锁定所属请求、验证记录和号码，复核用途、发送频率和验证失败次数。重发被限流时保留原验证码。允许重发且原验证码仍有效时，用原记录 ID 和新验证码计算校验值，若与原 `code_mac` 相同则重新生成验证码。
3. 重发时先删除上一轮记录。插入新记录后，以新记录 ID 和验证码为输入计算 HMAC-SHA-256，将校验值、过期时间和请求进度一并提交。
4. 事务提交成功后调用短信服务。Account 根据本地操作或已核实的 app 确定发起方，按[验证用途](../product/account-phone-sign-in-and-authorization-challenge.zh.md#手机号验证)选择短信模板。仅当 Authorization Challenge 初始请求提供了[账号提示](#发起授权请求)时，才使用带提示的登录模板。重发沿用原提示，接入 app 不能指定模板或修改固定文案。

短信服务明确拒绝发送时，后端重新锁定所属请求，按验证记录 ID 核对发码轮次。只有该轮仍在等待验证时才清除 `code_mac`，记录发送失败。属于统一登录入口的交互还须递增修订号。发送结果未知时，后端保留本轮验证码，用户仍可提交实际收到的验证码。后端不自动补发。

更正号码时，后端先清除本次请求中对应用途的验证记录，再接受新号码。

### 校验与限流

统一登录入口的 `verificationCode` 和 Authorization Challenge 的 `verification_code` 均须为匹配 `^[0-9]{4}$` 的字符串。后端在持有所属请求锁时核对验证记录、用途和期限，用 [`hmac.Equal`](https://pkg.go.dev/crypto/hmac#Equal) 比较校验值。验证通过时清除 `code_mac`，写入 `verified_at`，将 `expires_at` 改为验证结果的过期时间，并按用途保存结果。并发提交同一正确验证码时，只有一次能推进请求。

后端通过 `internal/ratelimit` 和共享 Redis 限制来源 IP、入口绑定或 OAuth client 的请求频率。Authorization Challenge 还按 `auth_session` 的摘要限流。同一号码跨入口、跨用途共用发送和校验限制，初始值如下：

| 操作 | 同一号码的限制 | 超限处理 |
| - | - | - |
| 发送短信 | 每 60 秒最多 1 次，每小时最多 5 次 | 返回可重试时间，不发送短信 |
| 校验验证码 | 10 分钟内最多失败 3 次 | 终止本次验证，限制解除前不能向该号码发码或校验该号码的验证码 |

后端在持有号码锁时检查失败次数。仅当输入格式正确、当前验证码有效但校验值不匹配时，才计一次失败。重发、更换入口和新建请求都不重置计数。

本次校验使失败次数达到上限时，后端先提交本次验证失效的结果，再返回错误。限制解除前，同一号码的其他发码和校验请求返回 `429` 和 `Retry-After`，不推进验证，也不影响已取得的验证结果。限流服务超时或不可用时，后端不发码、不接受验证结果，不改变已有验证状态。

### 可选账号

通过手机号登录时，后端在短信验证通过的事务中按手机号摘要查询绑定，生成可选账号列表。验证账号控制权时，只有目标账号尚未确定才生成列表。验证新号码时不生成列表。

列表只包含当时可以登录的账号，按绑定 ID 升序排列。`candidates` 的每一项只保存用户 ID 和当时的手机号绑定 ID。没有可选账号时保存空列表，未生成列表时为 SQL `NULL`。

恢复进度时，后端只返回原列表中仍可登录且原绑定仍有效的账号，不追加其他账号。

登录时，只有当前绑定总数小于 3 才能创建账号或新增绑定。暂时无法登录的账号也占用名额，不能按列表长度判断。

提交选择时，后端按请求和用途读取本轮验证记录。用户 ID 不在原列表中时，按输入错误处理，不查询该账号。否则，后端须[复核账号和绑定](#提交条件)，确认账号仍可登录且原绑定 ID 仍对应同一账号和手机号。复核失败时须重新验证手机号，即使该账号已重新绑定同一号码。

## 统一登录入口

Account Web 和 Account WeChat 沿用[入口绑定与会话](account-facades.zh.md#入口绑定与会话)。两个入口均可在 `authorize` 交互中使用手机号登录。只有 Account Web 支持 `signIn` 本地登录和账号页面的绑定查询与管理。登录时将手机号绑定到已有账号无需预先建立 Account session。

### 查询绑定与发起操作

Account Web 使用当前浏览器的 Account session 查询 `GET /account/user/phone-number` 和 [`GET /account/user/identities`](account-hosted-interaction.zh.md#已绑定账号列表)。两次查询均须携带查询参数 `expectedSessionID`，取加载账号资料时 `GET /account/session` 返回的 `id`。没有有效会话时返回 `401`，缺少该参数或格式有误时返回 `400`，会话 ID 不匹配时返回 `409`。`GET /account/user/phone-number` 也支持接入 app [凭用户访问令牌读取手机号](#读取手机号与查询同号账号关联)。

使用 Account session 查询手机号时，`enabled` 表示当前部署是否启用手机号登录。未绑定时 `binding` 为 `null`。已绑定时返回完整号码和绑定信息，不受 `enabled` 取值影响：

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

`phoneNumberRef` 沿用 [`identityRef` 的生成和校验方式](account-hosted-interaction.zh.md#已绑定账号列表)，密钥派生的 `info` 使用 `xbuilder/account/phone-number-ref/v1`。两者分别指定当前会话下的手机号绑定和第三方账号绑定，不能混用，也不能代替控制权证明。

`phoneNumber` 为绑定的 E.164 号码，`boundAt` 为本次绑定的创建时间。

两个查询分别在只读事务中根据当前账号的全部绑定计算 `removable`，不依赖另一接口的响应或第三方账号列表的分页范围。移除指定项后，仍有[可用的登录方式](#解绑复核)时才返回 `true`。

Account Web 通过 `POST /account/interactions` 发起管理操作。以下三种交互都要求有效的 Account session，初始步骤均为 `proveAccountControl`。后端在创建交互的事务中核对当前会话和绑定，将当前账号固定为目标账号。

| `type` | 其他输入 | 创建条件 |
| - | - | - |
| `addPhoneNumber` | `expectedSessionID` | 当前会话 ID 与加载账号资料时一致，已启用手机号登录且当前账号未绑定手机号 |
| `changePhoneNumber` | `phoneNumberRef` | 引用匹配当前会话下的手机号绑定，且已启用手机号登录 |
| `removePhoneNumber` | `phoneNumberRef` | 引用匹配当前会话下的手机号绑定，且解绑后仍有可用的登录方式 |

没有有效会话时返回 `401`。不满足表中的创建条件时返回 `409`。`removeIdentity` 仍以 `identityRef` 指定第三方账号，创建时同样检查解绑条件。

### 提交手机号验证

`GET /account/interactions/{handle}` 返回[当前步骤和允许的操作](account-hosted-interaction.zh.md#读取进度)。下列手机号验证操作通过 `POST /account/interactions/{handle}/actions` 提交，JSON 请求体包含 `action`、该操作所需的输入和 `expectedRevision`。手机号和验证码均为字符串。后端按 `action` 校验请求结构，再按步骤和已确定的目标账号复核输入。

| 步骤 | 操作 | 输入与处理 |
| - | - | - |
| `signIn` | `sendPhoneCode` | 提交 `phoneNumber`，向登录号码发码 |
| `proveAccountControl` | `sendPhoneCode` | 目标账号未确定时提交 `phoneNumber`，已确定时不接受该字段 |
| `enterPhoneNumber` | `sendPhoneCode` | 提交 `phoneNumber`，向待绑定或更换的新号码发码 |
| `verifyPhoneNumber` | `resendPhoneCode` | 向本次验证的号码重新发码，不接受号码或用途 |
| `verifyPhoneNumber` | `verifyPhoneNumber` | 提交 `verificationCode`，按本次验证的用途处理结果 |

发码后进入 `verifyPhoneNumber`，响应包含 `purpose`、`maskedPhoneNumber`、`codeExpiresAt` 和 `resendAt`，分别表示[验证用途](#号码与用途)、本次验证的脱敏号码、验证码过期时间和最早重发时间。没有有效验证码时省略 `codeExpiresAt`，不提供校验操作。重发限制解除后，只要本轮验证仍在进行，重新读取进度即可取得 `resendPhoneCode`，不要求修订号变化。

手机号或验证码格式错误，或用户将原号码作为新号码提交时，后端将 `fieldErrors` 中对应字段的值设为 `invalid`，不递增修订号。验证码有误时，后端记录失败，递增修订号并返回 `200` 和更新后的交互状态。尚可重试时，`resultCode` 为 `authenticationFailed`。提交已过期的验证码或短信服务明确拒绝发送时，`resultCode` 分别为 `phoneCodeExpired` 或 `phoneCodeSendFailed`。

达到验证失败次数上限时，后端终止本次验证，按[验证用途返回](#返回与恢复)，`resultCode` 为 `phoneVerificationBlocked`。暂时超过请求频率限制时返回 `429` 和 `Retry-After`，限流服务不可用时返回 `503`，两者都不推进交互。

### 选择账号与提交账号操作

登录号码验证通过后进入 `resolvePhoneNumber`。验证账号控制权时，只有目标账号尚未确定且有可选账号，才进入 `selectTargetAccount`。两个步骤都返回 `maskedPhoneNumber` 和可选账号列表 `accounts`，每项为一个 [XBuilder 账号摘要](account-hosted-interaction.zh.md#读取进度)。

只有列表非空时才提供 `selectAccount`。该操作的必填参数 `userID` 取所选账号的 `id`。其他操作不接受 `userID`。

在 `resolvePhoneNumber` 步骤，只有绑定总数未达上限时才提供 `checkUsername`、`createAccount` 和 `linkAccount`，并返回 `profileSuggestion`。其中 `username` 为随机生成的用户名建议，`displayName` 为 `null`，`defaultAvatar` 为默认头像预览。已达上限且没有可选账号时，用户只能改用其他登录方式或取消登录。

| 步骤 | 操作 | 输入与处理 |
| - | - | - |
| `resolvePhoneNumber` | `selectAccount` | 复核后登录所选账号 |
| `resolvePhoneNumber` | `checkUsername` | 提交 `username`，检查格式和可用性，不预留用户名 |
| `resolvePhoneNumber` | `createAccount` | 提交 `username`、`displayName` 和 `"avatarSource": "default"`，创建账号、绑定手机号并登录 |
| `resolvePhoneNumber` | `linkAccount` | 提交 `targetSource`，进入 `proveAccountControl` [验证账号控制权](#验证账号控制权) |
| `selectTargetAccount` | `selectAccount` | 复核后只为所选账号生成控制权证明 |
| `confirmLink` | `confirmLink` | 按交互中记录的目标账号和待绑定对象完成绑定或更换 |
| `confirmRemoval` | `confirmRemoval` | 按交互中的选定项和保留项复核并解绑 |

在 `resolvePhoneNumber` 步骤选择账号即确认登录，不进入第三方身份登录的 `confirmSignIn` 步骤。选择账号、创建账号或确认绑定成功后，`signIn` 交互结束。`authorize` 交互按[有效权限](account-hosted-interaction.zh.md#用户授权与授权码)进入 `completeAuthorization` 或 `reviewPermissions`，只有前者可自动提交 `continueToApp`。

`userID` 不在[本轮验证的原列表](#可选账号)中时，响应包含 `"fieldErrors": { "userID": "invalid" }`，交互修订号不变。所选账号已无法登录或原绑定已失效时，后端清除本次验证结果。登录时按 `chooseSignInMethod` 返回，验证控制权时按 `verifyAgain` 返回。

例如，用户在 Account Web 发起本地登录，提交 `sendPhoneCode` 后收到修订号 2。用户输入验证码后，页面提交：

```json
{
  "action": "verifyPhoneNumber",
  "verificationCode": "0528",
  "expectedRevision": 2
}
```

若该号码已绑定三个账号，只有一个账号可用，响应如下：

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

只有用户选定该账号后，页面才提交：

```json
{
  "action": "selectAccount",
  "userID": "83",
  "expectedRevision": 3
}
```

### 验证账号控制权

登录时提交 `linkAccount`，`targetSource` 为 `currentSession` 时固定当前账号，为 `authentication` 时由本次验证确定目标。未登录时只接受 `authentication`。账号页面发起的操作始终以当前账号为目标。

`proveAccountControl` 沿用 `authenticate` 和 `proveWithPassword`，启用手机号登录时还可通过 `sendPhoneCode` 验证：

- 目标账号已确定时，返回 `targetAccount`。只有该账号已绑定手机号时才提供 `sendPhoneCode`，并以 `maskedPhoneNumber` 显示验证所用的号码。验证通过后直接生成证明，不返回可选账号
- 目标账号未确定时，后端在短信验证通过后检查[可选账号列表](#可选账号)。列表非空时进入 `selectTargetAccount`，由用户选择目标账号。列表为空时清除本次控制权验证结果，返回 `proveAccountControl` 和 `authenticationFailed`

登录时绑定已有账号，发起入口在 `proveAccountControl`、`verifyPhoneNumber` 和 `selectTargetAccount` 中通过 `pendingIdentity` 或 `pendingMaskedPhoneNumber` 展示待绑定的第三方身份或手机号。`maskedPhoneNumber` 只表示本次验证控制权所用的号码。

在账号页面添加第三方账号时，若待绑定身份来自协助认证，后端在接受 `sendPhoneCode` 前复核该身份仍有效。发码事务提交后，无论短信是否送达，待绑定身份按[交互期限](account-hosted-interaction.zh.md#过期与清理)保留。

[协助入口](account-facades.zh.md#协助入口配对)通过 `GET /account/authentication-attempts/{reference}` 读取认证信息。`purpose` 为 `proveAccountControl` 时，按 `interactionType` 说明用途。`authorize` 和 `signIn` 表示登录时绑定已有账号，`addPhoneNumber`、`changePhoneNumber` 和 `removePhoneNumber` 分别表示在账号页面绑定、更换和解绑手机号。协助入口不接收手机号或可选账号资料。

[控制权证明](account-hosted-interaction.zh.md#控制权证明)记录验证依据的类型和 ID，区分手机号绑定、第三方账号绑定和密码凭证。用手机号取得的证明从短信验证通过时起算，不从选择账号时重新起算。证明只适用于本次交互的目标账号和操作对象。登录时绑定手机号，后端记录本次登录号码的验证记录 ID。在账号页面新增绑定时，证明限于本次新增操作。更换或解绑时，后端还须核对原绑定 ID。

完成验证后，后端按操作对象决定下一步：

| 场景 | 处理 |
| - | - |
| 登录时将手机号绑定到已有账号 | 复核目标账号的[绑定条件](#写入手机号绑定)，通过后进入 `confirmLink` |
| 在账号页面绑定或更换手机号 | 进入 `enterPhoneNumber` 验证新号码。重新验证控制权后，若新号码验证结果仍有效，则跳过该步骤。后端复核[绑定条件](#写入手机号绑定)，通过后进入 `confirmLink` |
| 绑定第三方账号 | 保留 `pendingIdentity`，进入 `confirmLink` |
| 解绑手机号或第三方账号 | [复核解绑条件](#解绑复核)，通过后进入 `confirmRemoval` |

控制权证明仍有效且来自[协助认证](account-facades.zh.md#处理认证结果)时，后端在 `enterPhoneNumber`、`confirmLink` 和 `confirmRemoval` 步骤向发起入口返回 `authenticatedIdentity`。`verifyPhoneNumber` 不返回该字段。用户开始重新验证控制权或证明失效后，后端不再返回原身份。

`confirmLink` 返回 `targetAccount`。绑定第三方账号时返回 `pendingIdentity`，绑定或更换手机号时返回 `pendingMaskedPhoneNumber`，更换时还须返回 `originalMaskedPhoneNumber`。用户核对的号码来自当前交互的验证记录和原绑定。

`confirmRemoval` 解绑第三方账号时返回 `selectedIdentity`，解绑手机号时返回 `selectedPhoneNumber`。`remainingIdentities` 列出所有保留的第三方账号，没有时返回空数组。保留手机号时还返回 `remainingPhoneNumber`。手机号摘要包含 `maskedPhoneNumber`、`boundAt` 和 `enabled`，第三方账号仍以 `provider.enabled` 标明可用性。确认页面只使用同一响应中的这些字段。

### 返回与恢复

后端接受返回或改选操作时，终止本次认证尝试并清除不再适用的验证记录。返回、改选或取消都不改变原会话。

| 操作 | 返回步骤 | 处理 |
| - | - | - |
| `chooseSignInMethod` | `signIn` | 清除待处理身份、资料建议、目标账号、证明和本次交互的所有手机号验证记录 |
| `chooseResolution` | `resolvePhoneNumber` 或 `resolveIdentity` | 保留登录时已验证的号码或待处理的第三方身份和资料建议，清除目标账号、控制权验证及其证明 |
| `chooseProvider` | `addIdentity` | 在账号页面改选第三方账号，保留当前账号，清除待绑定身份、控制权验证及其证明 |
| `verifyAgain` | `proveAccountControl` | 清除控制权验证、证明和解绑确认列表，保留已确定的目标账号、操作对象和仍有效的待绑定号码验证结果 |
| `editPhoneNumber` | `enterPhoneNumber` | 在账号页面更正新号码，清除新号码的验证码和验证结果，保留目标账号、原绑定和仍有效的控制权证明 |

在 `enterPhoneNumber` 步骤，即使尚未发码或控制权证明已过期，用户也可以提交 `verifyAgain`。

更正号码或达到验证码校验失败次数上限时，登录验证按 `chooseSignInMethod` 返回，控制权验证按 `verifyAgain` 返回，账号页面的新号码验证按 `editPhoneNumber` 返回。目标账号已确定时，用户不能更改验证控制权所用的号码。

读取进度时，若手机号验证结果已失效，后端不再返回本轮验证的可选账号列表，也不提供依赖该结果的操作。在 `selectTargetAccount` 步骤，若验证结果仍有效但[恢复后的列表](#可选账号)为空，后端不再提供 `selectAccount`，用户可以通过 `verifyAgain` 重新验证。

提交操作时，后端先核对[交互状态、修订号和会话](account-hosted-interaction.zh.md#提交条件)。在 `resolvePhoneNumber` 步骤提交 `checkUsername` 时，若登录号码的验证结果已失效或绑定名额已满，后端返回 `409`，不改变交互进度。页面重新读取进度，不重放该操作。

`cancel` 直接结束交互，`confirmRemoval` 按[解绑复核](#解绑复核)处理。用户主动返回或改选时，先按上表清除应放弃的状态，只复核返回后仍需保留的状态。后端按以下顺序处理失效情况：

1. 更换或解绑所针对的原绑定已失效时，交互进入 `invalidated`。
2. 登录号码验证结果失效时，按 `chooseSignInMethod` 返回。即使用户正在验证目标账号，也不能继续绑定该号码。
3. 用于验证目标账号的手机号绑定、`selectTargetAccount` 中的验证结果或控制权证明失效时，按 `verifyAgain` 返回。已确定的目标账号不变，否则由下次验证确定。
4. 账号页面的新号码验证结果失效时，清除该结果。控制权证明仍有效时按 `editPhoneNumber` 返回。若正在重新验证控制权，则在验证通过后进入 `enterPhoneNumber`。

发起或继续验证新号码时都须复核控制权证明。证明失效时废弃尚未通过校验的新号码验证码，不影响此前已通过且仍有效的新号码验证结果。

提交结果未知时，发起入口先读取进度，不重放操作。读取、恢复和错误响应沿用[交互接口的错误处理](account-hosted-interaction.zh.md#错误处理)，不能恢复新会话凭证。

## OAuth Authorization Challenge

### OAuth client 登记

[OAuth client 管理接口](account-app-integration.zh.md#app-与-client-管理)要求 `accountAdmin` 权限。管理员启用 Authorization Challenge 前须核实[接入 app 与 Account 的关系](../product/account-phone-sign-in-and-authorization-challenge.zh.md#接入条件与权限范围)。

`AccountOAuthClient` 包含必填布尔字段 `authorizationChallengeEnabled`。`GET /admin/account/apps/{appID}/oauth-clients` 返回的 `data` 数组元素、`GET /admin/account/apps/{appID}/oauth-clients/{oauthClientID}` 返回的详情以及创建和更新的响应均使用该模型。

创建请求省略 `authorizationChallengeEnabled` 时默认为 `false`，更新请求省略时保留原值。显式提交 `false` 表示关闭，不接受 `null`。

在 `AccountOAuthClient` 和创建请求中，`authorizationChallengeEnabled` 排在 `grantTypes` 和 `redirectURIs` 之间。在更新请求中，该字段排在 `status` 和 `redirectURIs` 之间。创建和更新请求中的可选审计原因 `reason` 放在最后。

创建 OAuth client 时，管理台和后端按下表校验登记信息。请求用户授权时，`grantTypes` 须包含 `authorization_code`，可同时包含 `refresh_token`。App 自主访问只允许 `client_credentials`。

| 接入用途 | `clientType` | `applicationType` | `authorizationChallengeEnabled` | `redirectURIs` |
| - | - | - | - | - |
| 仅通过统一登录入口请求用户授权 | 按应用类型登记 | 必填 | `false` | 至少一个 |
| 仅通过 Authorization Challenge 请求用户授权 | `confidential` | 省略 | `true` | 空 |
| 同时通过两种方式请求用户授权 | `confidential` | `web` 或 `wechatMiniProgram` | `true` | 至少一个 |
| App 自主访问 | `confidential` | 省略 | `false` | 空 |

使用统一登录入口时，沿用[应用类型、微信小程序 AppID 和回调地址的校验规则](account-facades.zh.md#oauth-client-登记)。只有登记了应用类型和回调地址的 OAuth client 才能通过 `POST /account/oauth/par` 推送授权请求。

不使用统一登录入口时，创建请求省略 `applicationType` 和 `wechatMiniProgramAppID`，`redirectURIs` 可省略或传空数组。后端将应用类型和小程序 AppID 写为 SQL `NULL`，响应中省略这两个字段。`redirectURIs` 和 `redirectURIPatterns` 均为 `[]`，不能配置回调地址。

例如，通过 `POST /admin/account/apps/{appID}/oauth-clients` 登记仅使用 Authorization Challenge 的 OAuth client：

```json
{
  "name": "device",
  "clientType": "confidential",
  "grantTypes": ["authorization_code", "refresh_token"],
  "authorizationChallengeEnabled": true
}
```

`PATCH /admin/account/apps/{appID}/oauth-clients/{oauthClientID}` 锁定登记记录，合并输入后校验完整配置。`clientType`、`applicationType`、`grantTypes` 和 `wechatMiniProgramAppID` 不可修改。

更新时沿用上表的校验规则，但允许仅使用 Authorization Challenge 的 OAuth client [关闭该方式](#关闭-authorization-challenge)。关闭后，该 client 不能发起用户授权请求，但仍可更新 `status` 或重新启用 Authorization Challenge。

仅[移除小程序回调地址](account-facades.zh.md#回调地址校验)时，不影响该 client 通过 Authorization Challenge 发起的请求和取得的授权码。

### 发起授权请求

接入 app 后端按 [OAuth 2.0 for First-Party Applications 草案第 4.1 节](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-4.1)通过 HTTPS 调用 `POST /account/oauth/authorize-challenge`。初始请求和后续请求均使用 UTF-8 编码的 `application/x-www-form-urlencoded` 请求体，并通过 `client_secret_basic` 认证。Account 每次都须核对 app 和 OAuth client 的状态、接入资格及 client secret 的有效性，不接受 Account session 或访问令牌代替客户端认证。

接入 app 后端为本次请求生成独立的 PKCE verifier，将其与发起登录的应用实例关联。

[草案第 5.1 节](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5.1)允许实现定义附加参数。以下初始请求参数中，`login_method` 和 `account_display_hint` 由 Account 定义：

| 参数 | Account 的要求 |
| - | - |
| `response_type` | 必填，固定为 `code` |
| `client_id` | 可省略，提供时须与认证使用的对外 `clientID` 完全一致 |
| [`auth_session`](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5.3.1) | 接入 app 后端已为同一 OAuth client 和应用实例保存该值时必填，否则省略 |
| `code_challenge`、`code_challenge_method` | 必填，按 [PKCE S256](https://www.rfc-editor.org/rfc/rfc7636.html#section-4.2) 计算挑战值，算法固定为 `S256` |
| `scope` | 必填，按 PAR 的规则校验用户委托权限，多个权限以空格分隔，不得重复 |
| `login_method` | 必填，仅支持 `sms_otp`（短信验证码登录）。Account 不根据 `login_hint` 推断登录方式 |
| `login_hint` | 必填，用户提供的[手机号](#号码与用途)。表单中号码开头的 `+` 编码为 `%2B` |
| `account_display_hint` | 可选，接入 app 提供的账号提示，仅用于验证码短信 |
| `state`、`ui_locales` | 可省略，沿用 PAR 的格式校验。本接口不通过回调返回结果，也不展示页面，因此不保存或回传这两个字段 |

Account 只从请求体读取参数，拒绝重复参数。解析初始请求时，后端按 [RFC 6749 第 3.1 节](https://www.rfc-editor.org/rfc/rfc6749.html#section-3.1)将空值视为未提供。提供非空的 `redirect_uri` 或混入后续操作的参数时，返回 `invalid_request`。

Authorization Challenge 不设默认权限范围。初始请求缺少 `scope` 或请求的范围不符合要求时，按 [RFC 6749 第 3.3 节](https://www.rfc-editor.org/rfc/rfc6749.html#section-3.3)返回 `invalid_scope`。缺少其他必填参数时返回 `invalid_request`。

`account_display_hint` 限 1 至 20 个 Unicode 码点，只允许汉字、ASCII 字母、数字 `0` 至 `9`、连字符和下划线，须包含汉字或字母。接入 app 只提交提示本身，不得包含联系方式或诱导用户转交验证码的内容。提示格式有误或未通过短信内容检查时，后端在发码前返回 `invalid_request`。

Account 不核实提示与账号的对应关系，不据此查找、筛选或选择账号，也不将其用作创建资料或授权依据。后端在短信验证通过或请求结束时清除 `payload.accountDisplayHint`，不在响应、授权码或令牌中返回提示。

初始请求中的 `auth_session` 只用于关联同一应用实例的请求，不能复用先前的验证结果或账号选择。接入 app 后端即使已取得授权码，也须[保留最近收到的值](#接入-app)。Account 在创建请求和计入短信发送次数前校验传入的 `auth_session`：

- 原请求属于同一 OAuth client 且仍在进行时，返回 `invalid_request`，不覆盖原请求
- 该值未知、不属于该 client 或已[失效](#过期与清理)时，返回 [`invalid_session`](#错误与恢复)

初始请求未携带 `auth_session` 且通过上述检查时，后端创建授权请求并发码，不消费 PAR，也不创建统一登录入口的交互。

### 继续授权请求

需要用户提供输入时，Account 按[草案第 5.2 节](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5.2)返回 `403` 和 `"error": "insufficient_authorization"`。响应中的 `auth_session` 是接入 app 须原样提交的不透明值，`step` 表示仍需提供的输入。[草案第 5.3 节](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5.3)将中间步骤及其参数交由授权服务器定义。Account 支持以下步骤：

| `step` | 附加字段 | 用途 |
| - | - | - |
| `verify_phone_number` | `code_expires_in`、`resend_after` | 验证码剩余有效秒数和距下次允许发码的秒数 |
| `select_account` | `accounts`、`can_create_account` | 可选账号列表和能否创建账号。没有可选账号但能创建时，列表为空 |

`code_expires_in` 不超过本次请求的剩余有效秒数，没有有效验证码时为 0。`resend_after` 表示重发的最短等待时间，可能超过验证码或请求的剩余有效期。重发时仍须检查请求是否有效。

`accounts` 中的每项包含 `id`、`username`、`display_name` 和 `avatar`。字段定义与[统一登录入口的账号摘要](account-hosted-interaction.zh.md#读取进度)一致，其中 `display_name` 对应 `displayName`。

Account 在同一授权请求中沿用首次签发的 `auth_session`，以便接入 app 在后续响应丢失后[读取进度](#错误与恢复)。接入 app 后端在后续请求中只提交最近收到的 `auth_session` 和当前操作所需的参数。Account 按 `auth_session` 的摘要和已认证的 OAuth client 查找请求，不接受同一 app 下的其他 client 代为提交。

| `action` | 适用步骤 | 其他输入与处理 |
| - | - | - |
| 省略 | 任一进行中的步骤 | 恢复当前进度，不重发验证码或代为提交上一次操作 |
| `resend_code` | `verify_phone_number` | 重发验证码 |
| `verify_phone_number` | `verify_phone_number` | 提交 `verification_code`。验证通过后，有可选账号或允许创建账号时进入 `select_account`，否则[结束请求](#错误与恢复) |
| `select_account` | `select_account` | 须将所选账号的 `id` 作为 `user_id` 提交，后端[复核账号和原绑定](#可选账号) |
| `create_account` | `select_account` | 仅当允许创建时提交。省略 `username` 时由后端分配用户名，省略 `display_name` 时以最终确定的用户名为昵称。新账号使用默认头像 |
| `cancel` | 任一进行中的步骤 | 结束请求，清除验证记录，返回 `400` 和 `access_denied` |

后续请求不得再次提交 `login_method`、`login_hint`、`account_display_hint`、`scope` 或 PKCE 参数。需要更正号码或提示时，接入 app 后端取消原请求，再使用新的 PKCE verifier 发起请求。

### 请求与响应示例

以下示例使用同一个 OAuth client，只列出请求体和响应体。接入 app 后端发起授权请求，提供账号提示“林嘉”：

```text
response_type=code&code_challenge=66FJfVrQ8Mcs4-hp_j-sIpHKsj72OET2irq2IoL-vIg&code_challenge_method=S256&scope=account%3Auser%3Aread&login_method=sms_otp&login_hint=%2B12025550123&account_display_hint=%E6%9E%97%E5%98%89
```

Account 发码后返回 `403`：

```json
{
  "error": "insufficient_authorization",
  "auth_session": "plZ7-FM_nX4DixOcUwowLUwwqMobOYYdCFTwkGqFWss",
  "step": "verify_phone_number",
  "code_expires_in": 120,
  "resend_after": 60
}
```

用户提供验证码后，接入 app 后端提交：

```text
auth_session=plZ7-FM_nX4DixOcUwowLUwwqMobOYYdCFTwkGqFWss&action=verify_phone_number&verification_code=0528
```

本例中，手机号只绑定了一个账号。验证通过后，用户可以选择该账号登录，也可以创建账号。Account 返回 `403`：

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

用户选定已有账号后，接入 app 后端提交：

```text
auth_session=plZ7-FM_nX4DixOcUwowLUwwqMobOYYdCFTwkGqFWss&action=select_account&user_id=83
```

如果用户选择创建账号，指定用户名 `ming_7`，并确认昵称“小明”和手机号绑定，则改为提交：

```text
auth_session=plZ7-FM_nX4DixOcUwowLUwwqMobOYYdCFTwkGqFWss&action=create_account&username=ming_7&display_name=%E5%B0%8F%E6%98%8E
```

### 签发授权码

后端锁定授权请求，复核用户的选择或[创建账号并绑定手机号](#写入手机号绑定)，再按账号和 app 检查[有效权限](account-hosted-interaction.zh.md#用户授权与授权码)。接入资格不能代替预授权，接入 app 也不能提交授权决定。

有效权限覆盖本次请求的全部权限时，后端沿用有效的 `account_app_grant`，不扩大用户授权范围。仅凭预授权即可签发且没有记录时，创建 `scope` 为空字符串的授权记录。后端按原请求的 `scope` 插入授权码记录，提交后返回 `200`：

```json
{
  "authorization_code": "szUAheSCh3fDcmX8TlOpIrUQV_AQ3VIbi0OOqUGgPy0"
}
```

权限不足或用户已撤销授权时，后端不创建或恢复用户授权，不签发授权码，返回 `403`：

```json
{
  "error": "consent_required"
}
```

Account 在此端点沿用 [OpenID Connect Core 第 3.1.2.6 节](https://openid.net/specs/openid-connect-core-1_0.html#AuthError)中 `consent_required` 的含义。该错误结束本次请求，不返回 `request_uri`。接入 app 可选用其名下支持统一登录入口的 OAuth client，通过 Account Web 或 Account WeChat [另行请求授权](../product/account-phone-sign-in-and-authorization-challenge.zh.md#用户授权)。新请求须重新生成 `state` 和 PKCE verifier，提交 PAR，不沿用原验证结果或账号选择。没有符合条件的 OAuth client 时，本次登录失败。

两种结果都在账号操作所在的事务中写入请求的 `consumed_at`，删除验证记录并提交审计事件。需要用户确认授权是正常的业务结果，不能因返回 `403` 而回滚新账号及其绑定。数据库或审计写入失败则回滚整个事务。

### 兑换授权码

接入 app 后端使用原 OAuth client 向 `POST /account/oauth/token` 认证，将响应的 `authorization_code` 作为 `code`，使用本次请求的 PKCE verifier 兑换令牌：

```text
grant_type=authorization_code&code=szUAheSCh3fDcmX8TlOpIrUQV_AQ3VIbi0OOqUGgPy0&code_verifier=2T1uwMpS2Xf0mkowJK3Cu5M4BA2idEmoFA60FmKzcnc
```

`CreateAuthorizationCodeOAuthTokenRequest` 的公共必填字段为 `grant_type`、`code` 和 `code_verifier`。后端先检查重复参数，再按 [RFC 6749 第 3.2 节](https://www.rfc-editor.org/rfc/rfc6749.html#section-3.2)将空值视为未提供。同一 OAuth client 可能持有两种授权码，后端根据授权码记录判断是否要求 `redirect_uri`。

| 签发方式 | 兑换条件 |
| - | - |
| 统一登录入口 | 按[原客户端类型](account-facades.zh.md#oauth-client-登记)认证或标识 OAuth client。`redirect_uri` 必填，并与[原授权请求的完整地址](https://www.rfc-editor.org/rfc/rfc6749.html#section-4.1.3)完全一致 |
| Authorization Challenge | 原 client 仍获准使用该方式，通过 `client_secret_basic` 认证，按[草案第 6 节](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-6)省略 `redirect_uri` |

参数重复、缺少必填参数或在兑换 Authorization Challenge 授权码时提供非空的 `redirect_uri`，均返回 `400 invalid_request`。授权码无效、所属 client 不符、回调地址与原请求不一致或 PKCE 校验失败时，返回 `400 invalid_grant`。

后端分别解析 PAR 和授权码，不能因部分授权码不含回调地址而放宽 PAR 的校验。兑换时在同一事务中复核 app、OAuth client、[PKCE verifier](https://www.rfc-editor.org/rfc/rfc7636.html#section-4.6)、用户授权和有效权限，消费未过期、未撤销且未使用的授权码并签发令牌。并发兑换同一授权码时，只有一次能提交。

只有原 OAuth client 支持 `refresh_token` 时才签发刷新令牌。刷新、撤销和收紧预授权沿用[用户令牌与权限变更规则](account-hosted-interaction.zh.md#用户令牌与权限变更)。

### 错误与恢复

OAuth 错误响应沿用 `OAuthError`，不返回交互接口的 `APIError`。只有 `insufficient_authorization` 响应包含 `auth_session` 和 `step`。OpenAPI 按 `step` 区分[验证手机号和选择账号](#继续授权请求)所需的字段。

`POST /account/oauth/authorize-challenge` 按以下规则处理输入错误、请求失效和服务异常：

| 情况 | HTTP 状态和 `error` | 后续处理 |
| - | - | - |
| 媒体类型不受支持 | `415 invalid_request` | 使用表单提交 |
| 请求格式有误、参数重复、缺少 `scope` 以外的必填参数、登录方式或账号提示无效、验证码格式有误或混用初始参数和后续操作 | `400 invalid_request` | 不发码，不推进请求 |
| 操作与步骤不符或 `user_id` 不在本轮验证的原列表中 | `400 invalid_request` | 保留当前步骤 |
| 初始请求携带 `auth_session`，且同一 OAuth client 的原请求仍在进行 | `400 invalid_request` | 保留原请求，不发码 |
| 客户端认证失败 | `401 invalid_client` | 返回 `WWW-Authenticate`，不透露请求进度 |
| OAuth client 未获准接入，或当前部署已停用手机号登录 | `400 unauthorized_client` | 拒绝发起或继续请求 |
| 初始请求缺少 `scope` 或请求范围不符合要求 | `400 invalid_scope` | 不发码 |
| `auth_session` 未知、归属不符、已过期或请求已结束 | [`400 invalid_session`](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-5.2.2.1) | 不区分具体原因，不返回账号或授权结果 |
| 验证码有误但失败次数未达上限、验证码过期或短信发送失败 | `403 insufficient_authorization` | 返回 `verify_phone_number`，`reason` 分别为 `invalid_code`、`expired_code` 或 `delivery_failed` |
| 指定的用户名格式有误、已被占用或昵称不符合要求 | `403 insufficient_authorization` | 返回 `select_account`，`reason` 分别为 `invalid_username`、`username_unavailable` 或 `invalid_display_name`。空字符串或仅含空白的值不视为省略。用户可更正后重新确认 |
| 提交创建时绑定名额已满，仍有可选账号 | `403 insufficient_authorization` | 返回更新后的列表、`"can_create_account": false` 和 `"reason": "phone_number_limit_reached"` |
| 本次校验使失败次数达到上限、所选账号或绑定失效、既没有可选账号也不能创建账号 | `400 access_denied` | 结束本次请求，清除验证结果 |
| 暂时超过频率限制或该号码已达到验证失败次数上限 | `429 temporarily_unavailable` | 返回 `Retry-After`，不推进请求 |
| 限流服务不可用 | `503 temporarily_unavailable` | 暂停发码和校验，不消耗验证码 |

短信验证通过、恢复 `select_account` 或提交创建时，后端在锁内复核可选账号和绑定总数。返回 `access_denied` 前，后端在同一事务中写入 `revoked_at` 并清除验证记录。此后即使有了空余名额，也不恢复原请求。

接入 app 后端收到 `400 invalid_session` 时，清除本次提交的失效值，并按请求类型处理：

- 初始请求携带了 `auth_session` 且用户仍在等待本次登录时，可省略该字段，保持其他参数不变，自动重试一次
- 后续请求不得重放。用户如需继续，须重新发起登录

初始响应丢失时，接入 app 不得自动重试，也不能用手机号或上次登录的 `auth_session` 查询本次进度。后续响应丢失时，可提交本次请求最近收到的 `auth_session` 读取进度，不重放原操作。请求已结束时不补发授权码。未收到授权码或无法确认兑换结果时，遵循[接入 app 的中断处理](../product/account-hosted-interaction.zh.md#接入-app-的中断处理)。

### 关闭 Authorization Challenge

后端在持有 OAuth client 更新锁的事务中关闭开关，为该 client 未完成的 Authorization Challenge 请求和带 `authorizationChallenge` 标记的未兑换授权码写入 `revoked_at`，清除相关验证记录并记录审计事件。重新启用不清除撤销时间。

关闭开关不影响 PAR、统一登录入口的交互和授权码，也不撤销已有用户授权或令牌。只要 app 和该 client 仍处于启用状态，已有令牌仍可按原规则使用和刷新。停用 app、停用 OAuth client 或撤销用户授权仍按各自的[失效范围](account-app-integration.zh.md#失效范围)处理。

## 读取手机号与查询同号账号关联

`OAuthScope` 在 `account:user:write` 后依次列出以下两项用户委托权限。PAR 和 Authorization Challenge 均可单独或组合请求。两项权限都可加入 app 的 [`preAuthorizedDelegatedScopes`](account-hosted-interaction.zh.md#管理接口)，不能加入 `appOnlyScopes`。

| 权限 | 接口 | `operationId` |
| - | - | - |
| `account:phone-number:read` | `GET /account/user/phone-number` | `getAccountUserPhoneNumber` |
| `account:phone-number-association:read` | `GET /account/user/phone-number/associations` | `listAccountUserPhoneNumberAssociations` |

接入 app 通过 `Authorization: Bearer <token>` 提交用户访问令牌。后端只按令牌确定当前账号，不接受 `expectedSessionID`、手机号或用户 ID。

`GET /account/user/phone-number` 仅在没有 `Authorization` 头时按 [Account Web 会话](#查询绑定与发起操作)处理。提供该头时，后端忽略会话 cookie，认证或权限校验失败不回退到会话。`GET /account/user/phone-number/associations` 不接受会话凭证。

后端在主库的同一个短时只读 `REPEATABLE READ` 事务中校验令牌、用户授权和有效权限，读取当前账号的绑定并完成查询，避免在并发换绑时用旧令牌读取新号码或其关联。查询成功后，在只读事务外更新令牌和用户授权的最近使用时间。

两项查询沿用[资料访问审计规则](account-app-integration.zh.md#审计与资料访问)。`account_access_log.operation` 区分读取手机号和查询同号账号关联。使用用户访问令牌时，`actor_user_id` 和 `target_user_id` 均取令牌对应的用户 ID。使用 app 自主访问令牌时，两者均为空。审计记录不包含手机号或关联列表，写入成功后才能返回查询结果。

### 读取手机号

查询成功时返回 `200`。未绑定时返回 `{ "binding": null }`。已绑定时只返回完整手机号和绑定时间，不包含部署开关、绑定引用或管理操作。停用手机号登录不影响读取。号码解密失败时返回服务器错误，不能视为未绑定。

```json
{
  "binding": {
    "phoneNumber": "+12025550123",
    "boundAt": "2026-08-06T09:45:00Z"
  }
}
```

### 同号账号关联

后端按 `phone_number_hash` 查询[当前有效的其他绑定](../product/account-phone-sign-in-and-authorization-challenge.zh.md#同号账号关联)，不解密手机号，不检查其他账号能否登录或是否已向该 app 授权。

查询成功时返回 `200`。`data` 按绑定 ID 升序列出其他账号，每项仅含字符串形式的 `userID`，最多两项，不分页。当前账号未绑定手机号或没有其他同号账号时，`data` 为空数组。以下示例中，另有两个账号与当前账号共用手机号：

```json
{
  "data": [
    { "userID": "84" },
    { "userID": "85" }
  ]
}
```

### 访问错误

请求参数有误时返回 `400`。接入 app 调用这两个接口时，认证和权限错误均沿用 `APIError`，同时返回 [`WWW-Authenticate`](https://www.rfc-editor.org/rfc/rfc6750.html#section-3.1)：

- 未提供认证凭证时返回 `401`，`WWW-Authenticate` 的值为 `Bearer`
- 令牌无效时返回 `401`，响应头中的 `error` 为 `invalid_token`
- 令牌有效但属于 app 自主访问或缺少所需权限时返回 `403`，响应头中的 `error` 为 `insufficient_scope`，`scope` 为当前接口要求的单项权限

## 事务与并发控制

### 锁顺序

读取绑定和统一登录入口的交互进度使用主库的短时只读 `REPEATABLE READ` 事务。写事务和 Authorization Challenge 的进度恢复使用 `READ COMMITTED`，按[交互的锁顺序](account-hosted-interaction.zh.md#读取与锁顺序)依次锁定：

1. App 和 OAuth client，取得锁后复核登记状态和客户端凭证
2. 入口绑定、交互和认证尝试，或当前 Authorization Challenge 请求
3. 本次操作的手机号验证记录和涉及的号码
4. 账号、手机号绑定、第三方账号绑定、来源记录、密码凭证和会话
5. 用户授权、授权码和令牌

每次只锁定涉及的记录。Authorization Challenge 请求虽然与授权码存放在同一张表中，但请求记录负责串行处理用户输入，先于账号加锁。兑换授权码不再读取请求记录。

同一号码可能尚无绑定，不能只锁定查询到的绑定行。后端使用 PostgreSQL 的[事务级咨询锁](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS) `pg_advisory_xact_lock(integer, integer)`，第一个键为手机号专用的命名空间，第二个键为号码摘要前 4 字节按大端解释的有符号整数。锁键相同的号码会串行处理，实际查询始终使用完整摘要。

更换号码时同时锁定原号码和新号码。锁键去重后按升序获取，同类记录按 ID 升序加锁。取得号码锁后，须用[新的查询语句](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED)读取绑定总数，不能使用等待锁之前的查询结果。若按预读结果取得的锁不足，回滚后按完整顺序重新加锁，不反向补锁。

### 提交条件

统一登录入口沿用[交互的提交条件](account-hosted-interaction.zh.md#提交条件)。即使新会话属于同一账号，`session_version` 或会话 ID 不匹配也不能提交。Authorization Challenge 要求请求属于原 OAuth client、未结束且步骤匹配。

提交账号操作时，后端须在锁内确认账号仍可登录，登录或证明控制权所用的绑定和凭证仍有效，且相应登录方式仍处于启用状态。待解绑项本身无须处于启用状态。统一登录入口完成登录后，后续授权按当前会话和授权条件处理，不再复核本次登录所用的手机号绑定。

后端取得所需锁后用 `clock_timestamp()` 核对请求、验证码、验证结果和证明的期限。提交操作时，须以本次操作所依赖的对象仍有效且未消费为条件更新所属请求。更新未命中时回滚本次写入，不重放操作。记录过期错误或回退步骤时，须核对失效的仍是本轮记录，不要求该记录仍在有效期内。

账号操作生效时，后端在同一事务中消费所需的验证结果和证明并推进交互或结束授权请求。同一请求并发提交选择和创建时，最多只有一项生效。取消 Authorization Challenge 请求和提交账号操作也不能同时生效。

### 写入手机号绑定

所有新增、更换和删除手机号绑定的路径均须持有号码锁和所属账号的行锁。新账号在插入前没有对应的账号行，后端先锁定号码并检查名额，再创建账号。

| 操作 | 事务内的处理顺序 |
| - | - |
| 创建账号 | 确认号码绑定总数小于 3，创建账号并插入初始绑定 |
| 绑定已有账号 | 先核对目标账号的绑定。已绑定相同号码时沿用该绑定，即使绑定总数已达上限也不拒绝。已绑定其他号码时拒绝。尚未绑定时检查名额并插入 |
| 更换手机号 | 先核对原绑定 ID 和账号，再检查新号码不同且有名额，最后删除原绑定并插入新绑定 |
| 解绑手机号 | 复核待解绑的绑定和全部保留项后删除原绑定 |

创建账号沿用[用户名和昵称校验、默认头像生成及上传](account-hosted-interaction.zh.md#创建账号)。生成用户名、用户名建议和头像种子时均不使用手机号或其摘要。默认头像在事务外准备，上传失败不创建账号。后端在事务内设置保存点，调用 `AccountUserService.CreateUser` 后写入绑定。插入发生唯一性冲突时先回滚到保存点，不留下未绑定的账号。

仅用户名冲突时，统一登录入口返回 `"fieldErrors": { "username": "unavailable" }`，页面保留其他输入。使用 Authorization Challenge 时，若用户指定了用户名，后端返回 [`username_unavailable`](#错误与恢复)。若用户名由后端分配，后端重新生成用户名并重试。未指定昵称时，后端随每次重试更新默认昵称。

为已有账号绑定手机号时，后端在进入 `confirmLink` 前和用户提交确认时分别核对绑定条件。沿用已有绑定时不重复记录新增绑定事件。目标账号已绑定其他号码时，按发起位置分别处理：

- 登录时按 `chooseResolution` 清除目标和证明，保留仍有效的登录号码验证结果，`resultCode` 为 `accountHasDifferentPhoneNumber`
- 在账号页面新增绑定时，交互进入 `invalidated`

需要新增绑定但名额不足时，不创建账号，也不移除原绑定。统一登录入口按以下方式处理：

- 登录时返回 `resolvePhoneNumber`，重新计算允许的操作，不向原列表追加账号。已进入绑定流程时同时清除目标和证明
- 账号页面按 `editPhoneNumber` 返回，请用户输入其他号码。有效的控制权证明可以继续使用

Authorization Challenge 按[可选账号和剩余名额](#错误与恢复)返回下一步或结束请求。

### 解绑复核

手机号和第三方账号的绑定变更共用所属账号的 `user` 行锁。用户自行解绑时，后端在发起操作、完成控制权验证和提交确认时分别排除待解绑项，检查全部保留项。每条有效且对应登录方式已启用的绑定计一次，不按身份提供方去重，不计来源记录、管理员托管密码或会话。是否能在当前入口发起认证不影响计数。

控制权验证通过后，若已不满足解绑条件，后端将交互标记为 `invalidated`。仍可解绑时，后端在 `removal` 中保存待解绑项和保留项的类型、绑定 ID、启用状态和展示资料。提交 `confirmRemoval` 时依次处理：

1. 原绑定已失效、不再属于目标账号或没有可用的保留项时，交互进入 `invalidated`，不删除绑定。
2. 控制权证明失效时，清除证明和确认列表，要求用户重新验证。
3. 按绑定类型和 ID 逐项比较保留项及其启用状态。即使数量相同，任一项发生变化也须更新列表并递增修订号，保留有效证明，请用户重新确认。昵称和头像的变化不影响判断。
4. 复核通过后删除选定的绑定。解绑第三方账号时先删除该绑定的来源记录。

### 绑定变更与凭证失效

为已有账号新增、更换或解除手机号绑定时，后端在同一事务中按以下步骤作废[受影响的授权码和令牌](../product/account-phone-sign-in-and-authorization-challenge.zh.md#绑定变更对授权码和令牌的影响)：

1. 持有账号行锁，按 ID 升序锁定该账号在各 app 下的有效 `account_app_grant` 记录。仅凭预授权签发的凭证也可能包含[手机号相关权限](#读取手机号与查询同号账号关联)，不能按用户授权记录的 `scope` 筛选。
2. 取得授权锁后，按 `grant_id` 查找未兑换的授权码、用户访问令牌和刷新令牌，包括管理员创建的访问令牌。按空格拆分授权码的 `payload.scope` 和令牌的 `scope`，逐项匹配 `account:phone-number:read` 和 `account:phone-number-association:read`。
3. 为包含任一权限且未撤销的凭证写入 `revoked_at`，不修改 `consumed_at` 或用户授权记录。

沿用原绑定或变更失败时不作废凭证。即使属于同一 token family，也按每个令牌自身的范围判断。例如，刷新令牌包含关联权限，但由它换取的访问令牌仅含 `account:user:read`，换绑后该访问令牌仍可使用。

签发包含手机号读取或同号账号关联权限的授权码前，后端先锁定账号，再查找或创建用户授权。兑换授权码、刷新令牌和管理员创建用户访问令牌时，沿用[用户授权的更新锁](account-app-integration.zh.md#锁顺序)，取得锁后复核凭证和授权。

签发事务先提交时，绑定变更事务须检查刚签发的授权码和令牌。绑定变更事务先提交时，新签发的授权码适用于变更后的绑定。

使用已作废的授权码或刷新令牌兑换令牌时，Account 返回 `400 invalid_grant`。原 client 再次提交已消费的刷新令牌时，即使该令牌已因换绑被撤销，仍按[重复使用刷新令牌的规则](account-app-integration.zh.md#用户授权-1)撤销整个 token family。

### 会话变更

统一登录入口将账号操作、会话变更、交互进度和审计记录一并提交。通过手机号登录时，未登录则创建会话，登录其他账号则撤销原会话并为目标账号创建会话。登录当前账号时，仅新增绑定才轮换会话，沿用相同绑定时保留原会话。

账号页面新增绑定或更换手机号时轮换当前会话，解绑时保留原会话。操作不影响其他会话。通过 Authorization Challenge 选择或创建账号时，不读取或修改任何入口的会话。

后端仅在提交成功后向发起入口[交付新会话凭证](account-facades.zh.md#会话变更)。在 `authorize` 交互中，统一登录入口随后单独提交 `continueToApp` 或用户的授权决定。拒绝授权、授权中断或未收到会话凭证都不回滚账号操作。

## 过期与清理

各项期限由后端配置，初始值如下：

| 对象 | 有效期 | 起算时间 |
| - | - | - |
| Authorization Challenge 请求 | 10 分钟 | 发起授权请求 |
| 短信验证码 | 2 分钟 | 本轮验证记录的 `created_at` |
| 手机号验证结果 | 5 分钟 | 验证通过 |
| 控制权证明 | 5 分钟 | 用于证明控制权的认证通过 |
| 授权码 | 5 分钟 | 签发授权码 |

统一登录入口的交互沿用[交互有效期和结果保留期](account-hosted-interaction.zh.md#过期与清理)。验证码、验证结果和证明的过期时间均不得晚于所属交互或授权请求的过期时间。读取进度、返回和重发不延长请求期限。

短信验证通过后，Authorization Challenge 请求的有效期以原请求和验证结果中先到期的为准。授权码独立过期，兑换时不要求原请求仍然有效。

`auth_session` 随授权请求结束、撤销或过期而失效。后端在账号操作完成或请求结束时删除关联的验证记录。定时清理按所属请求分批加锁，先删除验证记录，再回收已过期的交互和授权请求。清理延迟不能延长凭证的有效期。

## 前端与接入 app

### Account Web 与 Account WeChat

两个入口按 `actions` 提供可用操作。页面刷新或从后台恢复时，入口使用原交互句柄读取进度，按响应中的脱敏号码和时间恢复提示，不恢复验证码。

在 `resolvePhoneNumber` 步骤，页面不按可选账号数推断能否创建或绑定。在 `proveAccountControl` 步骤，只有 `authenticate`、`proveWithPassword` 和 `sendPhoneCode` 均不可用时，页面才提示无法验证目标账号。

通过手机号创建账号时，页面用 `profileSuggestion.username` 预填用户名和昵称，沿用[创建表单的昵称更新规则](account-hosted-interaction.zh.md#account-web)。提交 `createAccount` 时，两个字段均不能为空。

用户通过手机号创建账号或为已有账号绑定、更换手机号时，页面须在用户确认前说明[绑定手机号的影响](../product/account-phone-sign-in-and-authorization-challenge.zh.md#手机号与账号)。登录过程中，页面按[登录页的展示规则](account-hosted-interaction.zh.md#account-web)标明创建或绑定后将登录的账号。若会切换账号，还须展示 `currentAccount`。账号选择和确认绑定均须由用户提交。

Account WeChat 收到 `sessionToken` 时，先保存该凭证，再按[原调用关系](account-facades.zh.md#恢复原调用关系)继续授权。如果后端已签发新会话凭证，但 Account Web 或 Account WeChat 未收到或未能保存，用户须重新登录。

授权确认页按请求范围列出全部权限。`account:phone-number:read` 显示为“查看你绑定的完整手机号和绑定时间”，`account:phone-number-association:read` 显示为“查看与你共用手机号的其他账号的用户 ID”。

Account Web 只在账号页面展示完整手机号。进入交互时清除完整号码，返回账号页面时按当前会话重新查询两类绑定，不采用离开页面前发起的查询结果。查询绑定或发起变更时收到 `409`，页面丢弃旧会话的数据及迟到响应，重新查询会话，再加载账号资料和两类绑定，不自动重试变更。收到 `401` 时清除原账号资料和绑定信息。

### 管理台

配置 app 的权限时，管理台只在用户委托访问的预授权选项中分别列出读取手机号和查询同号账号关联两项权限，沿用[权限变更说明](account-hosted-interaction.zh.md#管理台)的填写要求。

登记 OAuth client 时按 `grantTypes` 区分用户授权和 app 自主访问。创建用户授权 client 时，根据是否使用统一登录入口决定是否收集应用类型和回调配置。只有支持授权码流程的 confidential client 才能启用 Authorization Challenge。编辑时独立提交开关和客户端状态，不以停用 client 代替关闭开关。

### 接入 app

接入 app 后端按 Account 部署、OAuth client 和应用实例隔离保存 `auth_session`。收到新值时替换旧值。用户在接入 app 中退出登录时，后端清除该实例保存的值。接入 app 不能依赖 [`auth_session` 的有效期](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-first-party-apps-04#section-9.6.2)判断能否继续授权。

接入 app 后端按登录请求串行提交重发和校验操作。操作超时后，若[读取进度](#错误与恢复)仍返回 `verify_phone_number`，不能据此断定原操作未生效。无法确认发码轮次时，须取消原请求并由用户重新发起登录，避免将上一轮的验证码提交到新一轮。

处理响应时，须在同一原子操作中核对当前操作、登录请求和保存的 `auth_session`，再按响应更新进度、替换或清除该值，并决定是否[重试](#错误与恢复)。原操作的迟到响应不得覆盖新进度。若登录请求已取消或被替换，或保存的值已更新，则不修改该值，也不重试。

后端将 PKCE verifier 和可选账号列表与本次登录请求关联，只向发起登录的应用实例提供当前步骤所需的资料和操作，不向前端或设备下发 client secret、`auth_session`、PKCE verifier 或授权码。

接入 app 可以用 `accounts` 中的 `id` 匹配本产品已有的资料，帮助用户辨认账号。用户事先指定用户名时，接入 app 可在首次收到列表后按用户名核对。接入 app 不得仅凭昵称、读音或列表中只有一个账号推断用户的选择。

提交 `user_id` 前，接入 app 后端须核对用户的选择来自本次登录请求，且所选用户 ID 仍在列表中。恢复进度时不得按用户名改选其他账号。

创建账号前，接入 app 须说明[账号资料的默认规则](../product/account-phone-sign-in-and-authorization-challenge.zh.md#创建账号-1)和[绑定手机号的影响](../product/account-phone-sign-in-and-authorization-challenge.zh.md#手机号与账号)，让用户核对资料并确认创建账号和绑定手机号。

接入 app 仅在等待用户选择或创建账号时保留可选账号列表。接入 app 结束本次登录或获知授权请求已结束时，立即清除列表，不在新请求中沿用用户的选择。

接入 app 后端参照[小程序登录请求的处理方式](account-facades.zh.md#请求与回调的关联)，以原子操作将本次登录请求从等待结果改为正在兑换。只有更新成功的实例才提交授权码。不再需要兑换时立即清除 PKCE verifier。

接入 app 后端须在同一原子操作中核对登录请求与应用实例的关联并保存登录结果，不能凭用户 ID 登录。若请求已取消、被替换或过期，后端须撤销本次兑换取得的令牌，不得建立或替换产品登录态。

用户在接入 app 中取消登录、重新发起登录或退出登录时，接入 app 后端先停止接受原请求的结果，再用原请求的 `auth_session` 取消仍在进行的授权请求。若此后才收到原请求的 `auth_session`，该值只用于取消原请求，不写回当前实例。始终未收到该值时，原请求到期后失效。

取消结果未知时，接入 app 后端用原请求的 `auth_session` 读取进度。若原请求仍在进行，须先取消或等待其失效，不能省略已保存的值另行发起授权。

## 请求保护与审计

统一登录入口沿用[请求来源校验和敏感页面保护](account-hosted-interaction.zh.md#请求保护与可观测性)。绑定查询、同号账号关联查询、交互和 OAuth 响应设置 `Cache-Control: no-store`，OAuth 响应还设置 `Pragma: no-cache`。

通过 Authorization Challenge 收集的手机号和验证码仅用于本次授权，接入 app 不得保存或回显验证码。接入 app 在业务中使用手机号或同号账号关联时，须[凭相应权限另行查询](#读取手机号与查询同号账号关联)。短信服务只接收发送所需的号码、验证码和模板参数。

代理、Account 和接入 app 不记录原始请求体、完整手机号、验证码、账号提示、可选账号资料、同号账号关联列表、`auth_session`、客户端凭证、授权码或令牌。错误报告、语音转写、分析事件和追踪数据同样适用。短信服务的错误只按类别处理，不透传原始响应。

后端通过 `internal/audit` 写入 `admin_audit_log`。统一登录入口沿用[交互审计](account-hosted-interaction.zh.md#会话与审计)，手机号变更记录用途、目标账号、变更前后的绑定 ID 和结果。Authorization Challenge 以 `account.auth-flow` 为资源类型，使用请求记录 ID，关联 app、OAuth client、目标账号和授权结果。创建账号但仍须用户确认授权时，分别记录账号创建成功和未签发授权码的原因。

启用或关闭 Authorization Challenge 时，管理审计记录原值、新值和操作人。发码失败、验证码校验失败和超限按安全事件分类。按用途和结果统计发送量、校验量、授权完成量和耗时，不将号码、账号或请求标识作为指标标签。

## 数据迁移与发布

### 数据库与接入配置

1. 完成[入口绑定与交互表迁移](account-facades.zh.md#数据迁移与发布)后，暂停创建 OAuth client。在同一事务中创建手机号绑定表和验证表，增加 `account_interaction.original_phone_binding_id` 和 `account_oauth_client.authorization_challenge_enabled`。将已有 client 的开关回填为 `false` 后设为 `NOT NULL`，不设置数据库默认值。
2. 按 [API 边界](../product/account-phone-sign-in-and-authorization-challenge.zh.md#api-边界)同步更新 OpenAPI、后端和调用方。所有实例均显式写入开关后恢复创建 OAuth client。已有账号不从第三方资料推断手机号，已有授权码仍按原回调地址兑换。
3. 所有实例均能处理[绑定变更与凭证失效](#绑定变更与凭证失效)后，才能开放读取手机号和查询同号账号关联的权限。
4. 确认所有入口都支持新的交互步骤和解绑规则，核对带提示和不带提示的短信模板、号码范围、密钥及共享限流配置后启用手机号登录。管理员分别批准 OAuth client 接入和配置 app 预授权。

### 停用手机号登录

后端通过 `internal/config` 中的 `AccountConfig` 统一启停手机号登录。切换时暂停受影响的交互、验证和绑定操作，等待各实例已受理的请求结束，包括按手机号判断能否解绑第三方账号的事务。不得让启用和停用两种配置同时受理请求。

计划停用时，须在上述请求结束后逐一检查已绑定手机号的账号，确认各账号仍有其他可用的登录方式。已停用的第三方登录方式不计入。

停用时，后端按以下规则处理未完成的请求。清除相应的验证记录，递增受影响交互的修订号后，再以一致的配置恢复服务：

1. 终止未完成的 Authorization Challenge 请求。已签发的授权码按原规则兑换。
2. 尚未完成手机号登录的交互按 `chooseSignInMethod` 返回 `signIn`，终止相应的认证尝试。已经登录并进入授权步骤的交互不回退。
3. 账号页面发起的手机号绑定和更换操作失效。其他操作中的短信控制权验证及其证明失效，按 `verifyAgain` 返回。

已有绑定仍可查询。满足[解绑条件](#解绑复核)时，用户可通过其他方式验证控制权并解绑手机号。重新启用不恢复旧验证码、验证结果或证明。

### 密钥管理

同一部署的各实例使用相同的号码查询、号码加密和验证码校验密钥。停用手机号登录后仍须能解密已有绑定，以支持手机号读取和解绑确认。

轮换号码查询或加密密钥时，暂停相关读写，按[停用手机号登录](#停用手机号登录)的规则清理未完成的验证。使用原密钥解密已有绑定，按新配置重算摘要并重新加密，保留绑定 ID。更换查询密钥时，须等原限流窗口结束后再使用新摘要计数。核对各号码的绑定集合不变且各实例配置一致后恢复服务。

## 验证

| 范围 | 关键用例 |
| - | - |
| 手机号验证 | 号码规范化、四位数字和前导零、过期和格式错误不计入失败次数、重发后原验证码失效且失败计数不重置、重发与校验并发、迟到的发送结果、过期和取消后不返回列表。同号跨入口和用途累计三次失败后只终止触发上限的验证，其他发码和校验请求返回 `429` |
| 账号选择 | 零至三个绑定、暂时不可登录的账号占用名额、重名、仅一个账号也须选择、恢复时排除原绑定已失效的账号且不追加新绑定的账号。不同请求、用途或验证轮次不共用列表或选择结果。拒绝列表外的用户 ID，同一账号重新绑定原号码后须重新验证 |
| 创建账号 | 检查用户名时，验证结果失效或名额已满返回 `409`，不推进交互。统一登录页的昵称随用户名变化直至用户编辑、Authorization Challenge 分别或同时省略用户名和昵称、分配的用户名冲突时重新生成并更新默认昵称、保留用户指定的昵称、用户名已被占用或资料无效时允许更正 |
| 登录与绑定 | 选择已有账号、同一绑定并发建立且名额已满、确认前目标已绑定其他号码、登录当前或其他账号时的会话变更 |
| 控制权证明 | 仅手机号可用、原号码和新号码分别验证、固定目标时拒绝指定号码、未选目标时验证结果过期、新号码验证与证明先后失效、更正新号码时证明已过期、证明失效时仍可返回改选目标账号 |
| 协助认证 | 协助入口说明本次操作的用途。发起入口仅在输入新号码和确认操作时展示用于验证的第三方账号。发码前可以重新验证，证明失效后读取进度不再返回原验证身份 |
| 绑定管理 | 查询或新增时会话 ID 不匹配，重新加载会话和绑定，不自动重试变更。会话轮换或重新绑定后旧引用失效、两个请求竞争最后一个名额、更换失败保留原绑定、同时解绑手机号和第三方账号、控制权证明与保留项同时失效、保留项数量相同但绑定或可用性变化 |
| OAuth client | 创建与更新的登记组合、开关省略和显式关闭、关闭唯一入口后更新状态、客户端凭证轮换、启用接入不授予权限 |
| `auth_session` | 按部署、client 和应用实例隔离、列表响应丢失后可用原值读取进度、取消结果未知时确认原请求状态、接入 app 后端收到新值时替换、退出登录时清除、原请求仍在进行时拒绝重复发起且不发码、签发授权码后保留但不能继续原请求、旧值失效时仅初始请求可自动重试一次、取消或替换后迟到的响应不覆盖新值 |
| 初始请求 | `scope` 缺失、为空、包含重复权限或超出范围时返回 `invalid_scope`。同一参数出现多次，或 `login_method` 缺失、为空或取值无效时，返回 `invalid_request`。以上情况均不发码 |
| 账号提示 | 省略或为空时使用普通模板，提示无效时不发码，重发时沿用原提示，拒绝在后续请求中修改提示。提示与用户名相同也不影响可选账号、选择或创建资料 |
| 后续请求 | 拒绝混用初始参数和后续操作、恢复时不发码、重发等待结束前请求已过期、超时后无法确认发码轮次、账号选择与创建并发、取消与提交并发、提交前名额用尽、预授权与撤销、权限不足仍保留新账号 |
| 权限范围 | 两项手机号权限可分别预授权，拒绝将其配置为 app 自主访问权限。两种入口均可单独或组合请求用户委托权限，拒绝仅支持自主访问的权限。有效权限只覆盖部分请求时，Authorization Challenge 返回 `consent_required`，不缩减范围签发授权码 |
| 授权码与令牌 | 同一 OAuth client 的两种授权码、回调地址省略与空值等价、重复或多传回调地址、PKCE 不匹配、并发兑换、关闭后重新启用不恢复旧请求或授权码、其他入口和已签发令牌不受影响 |
| 读取手机号 | 会话与令牌各自的响应字段、未绑定、停用手机号登录、解密失败、交互中只显示脱敏号码、迟到响应不恢复旧号码 |
| 同号账号关联 | 无绑定、排除本人、其他账号暂时无法登录、停用手机号登录、只返回其他账号的用户 ID |
| 委托查询 | 本人资料、手机号和关联权限互不替代，拒绝 app 自主访问令牌，无效令牌不回退到会话。查询与换绑并发时不跨绑定读取，访问审计写入失败时不返回数据 |
| 绑定变更与凭证失效 | 新增、换绑、解绑和重新绑定同一号码，跨 app 作废含任一手机号权限的凭证，覆盖空范围授权、同一 token family 中的不同范围、已消费的刷新令牌再次提交、并发签发和刷新。沿用绑定、变更失败或其他账号变更绑定不作废本账号的凭证 |
| 中断与数据保护 | 会话轮换后旧操作失效、授权响应丢失、取消后收到令牌、取消与保存登录结果并发、审计失败回滚、日志和监控不含敏感数据 |
| 部署切换 | 已受理的解绑按原配置完成，停用前检查其他登录方式是否可用，停用后仍可查询和解绑，已签发的授权码仍可兑换，重新启用不恢复证明，密钥轮换不改变绑定 |
