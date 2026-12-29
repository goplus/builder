# XBuilder Account facades 技术设计

Account Web 和 Account WeChat 通过同一套接口创建交互、读取进度和提交操作。发起交互的入口负责返回授权结果。需要跨入口认证时，协助入口只处理原交互中的一次第三方认证，不创建新的交互。

本文档定义 [XBuilder Account facades](../product/account-facades.zh.md) 的接入配置、入口绑定、跨入口认证和授权结果的返回方式。交互步骤、账号操作和授权处理见 [XBuilder Account hosted interaction 技术设计](account-hosted-interaction.zh.md)。完整 OpenAPI 契约由 [`docs/openapi.yaml`](../openapi.yaml) 定义，并随接口实现与前端接入同步更新。

## 实现结构

### 后端

Account 后端位于 [goplus/builder-backend](https://github.com/goplus/builder-backend)。两个入口共用[交互服务](account-hosted-interaction.zh.md#后端)，由该服务统一处理交互步骤和授权规则。

| 模块 | 职责 |
| - | - |
| `cmd/xbuilder-backend` | 区分浏览器和小程序请求，校验请求来源，读写入口凭证，返回 JSON 或重定向浏览器 |
| `internal/controller` | 校验 OAuth client 登记、创建交互、提交操作和协助认证的请求字段与提交方式 |
| `internal/account` | 核对接入配置、入口绑定和会话，管理认证尝试，验证第三方凭证并生成授权响应 |
| `internal/model` | 定义 OAuth client、入口绑定、会话和认证尝试的持久化模型 |

XBuilder 作为接入 app 时，产品后端负责[小程序登录请求](#接入-app-的登录请求)的创建、恢复和取消，校验回调并代小程序和内嵌网页兑换授权码、刷新和撤销令牌。这些操作不属于 Account 的交互服务。

### 前端

[goplus/builder](https://github.com/goplus/builder) 中的 Account Web 位于 `gui/`，XBuilder 主小程序使用 `miniprogram/` 下的独立 TypeScript 工程。

| 模块 | 职责 |
| - | - |
| `gui/src/apps/account` | 在 Account Web 展示认证方式和交互进度，通过 `/authenticate` 页面协助认证 |
| `gui/src/apis/account` | 为 Account Web 封装交互和协助认证请求，根据操作和认证方式选择表单或 JSON |
| `gui/src/apps/xbuilder/pages/admin` | 按接入用途和应用类型展示并校验 OAuth client 配置 |
| `miniprogram/pages/account/index` | 在 XBuilder 主小程序中处理授权请求，展示交互页面并将结果交还原调用方 |
| `miniprogram/pages/account/verify` | 在主小程序中协助 Account Web 完成微信认证 |

Account Web 支持 `authorize`、`signIn`、`addIdentity` 和 `removeIdentity` 四种[交互](account-hosted-interaction.zh.md#account-web-创建交互)。只有 Account Web 可以读取[已绑定账号列表](account-hosted-interaction.zh.md#已绑定账号列表)，并用 `identityRef` 指定要解除的绑定。

Account WeChat 只创建 `authorize` 交互。授权页使用交互句柄读取进度，协助认证页使用协助引用定位一次认证尝试。打开协助认证页不替换授权页保存的请求。

用户只在发起入口确认登录和授权。Account WeChat 沿用 [Account Web 展示账号、接入 app 和权限的规则](account-hosted-interaction.zh.md#account-web)，还须核实[原调用关系](#恢复原调用关系)。

接入 app 只通过 OAuth 请求用户授权，不调用交互或协助认证接口。XBuilder 主小程序的产品模块和需要独立授权的内嵌网页分别向产品后端发起登录，保存原业务页面与登录请求的关联。即使产品模块与 Account 模块在同一个小程序中运行，产品模块也不能用 Account session 访问产品 API。

## 接入配置

接入 app 按[接入用途](account-app-integration.zh.md#oauth-client)分别登记 OAuth client。用于用户授权的 client 还须按应用类型分别登记。同一 app 的这些 client 共用[预授权配置和用户授权](account-hosted-interaction.zh.md#app-预授权与用户授权)。

### OAuth client 登记

[创建 OAuth client 的请求和 `AccountOAuthClient`](account-app-integration.zh.md#app-与-client-管理)包含以下两个字段，创建后均不可修改。两者都不适用于仅支持 `client_credentials` 的 client。不适用的字段不得提交，响应中省略，对应的 `account_oauth_client` 列为 `NULL`。

| 字段 | PostgreSQL 列 | 含义 |
| - | - | - |
| `applicationType` | `application_type`，`smallint` | 接入应用类型，支持 `authorization_code` 的 client 必填 |
| `wechatMiniProgramAppID` | `wechat_mini_program_app_id`，`text` | 发起调用并接收回调的微信小程序 AppID。应用类型为 `wechatMiniProgram` 时必填，其他类型不适用 |

在创建请求和响应中，`applicationType` 紧跟 `clientType`，`wechatMiniProgramAppID` 排在回调配置之后。创建请求中的可选审计原因 `reason` 放在最后。

`clientType` 表示 client 能否安全保管自己的凭证，`applicationType` 决定可用的授权入口和回调规则。管理台和后端按下表校验登记信息：

| `applicationType` | `clientType` | 授权入口 | 回调地址 |
| - | - | - | - |
| `web` | `public` 或 `confidential` | Account Web | 生产环境使用 HTTPS，本地开发可使用 HTTP 回环地址 |
| `native` | `public` | Account Web | 优先使用与应用关联的 HTTPS 地址，也可使用[基于反向域名的私有 URI scheme](https://www.rfc-editor.org/rfc/rfc8252.html#section-7.1) 或 HTTP 回环 IP 地址 |
| `wechatMiniProgram` | `confidential` | Account WeChat | 仅允许 HTTPS 地址 |

每个 `wechatMiniProgram` client 只登记一个调用方 AppID。主小程序内部授权使用主小程序自身的 AppID。内嵌网页通过宿主小程序独立请求授权时，使用登记了宿主 AppID 的 `wechatMiniProgram` client，而非 `web` client。更换调用方须另建 client。

例如，同一产品的小程序原生页面和内嵌网页可以共用一个 client，分别使用以下两个回调地址：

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

### 回调地址校验

每个用于用户授权的 client 都要在 `redirectURIs` 中登记至少一个完整的回调地址。创建 client 和修改回调地址时，管理台和后端都要校验地址是否符合应用类型的要求。地址不得包含用户信息、片段或与 `code`、`error`、`state` 重名的查询参数。

后端受理 PAR 时，将 `redirect_uri` 与登记地址[按完整 URI 精确匹配](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1)。以下两种情况另有规则：

- `web` client 的 HTTPS 预览地址还可按[运维配置的预览规则](account-app-integration.zh.md#oauth-client)匹配。管理接口中的 `redirectURIPatterns` 为只读字段
- `native` client 使用 [HTTP 回环 IP 地址](https://www.rfc-editor.org/rfc/rfc8252.html#section-7.3)时，只有端口可以与登记值不同。例如，登记 `http://127.0.0.1/callback` 后，应用可以在 PAR 中提交 `http://127.0.0.1:49152/callback`

无论采用哪种规则，后端都在交互和授权码记录中保存本次 PAR 中的完整地址。返回授权结果和[兑换授权码](https://www.rfc-editor.org/rfc/rfc6749.html#section-4.1.3)时必须使用这个地址，不能再更换端口。

移除小程序专用 client 的回调地址时，后端在同一事务中记录管理审计，并作废该 client 使用该地址的未消费 PAR、未完成交互和未兑换授权码。对仍在[结果保留期](account-hosted-interaction.zh.md#过期与清理)内的相关交互，后端一并清除用于返回错误的回调地址和 `state`。重新登记原地址后，旧请求仍不能使用该地址。

## 入口绑定与会话

交互句柄定位一次交互，入口绑定标识浏览器或应用实例，Account session 确定当前登录账号。三者不能相互替代。发起入口和协助入口各自使用本实例的绑定。

| 用途 | Account Web | Account WeChat |
| - | - | - |
| 定位交互 | 页面 URL 片段中的交互句柄 | Account 模块为本次请求保存的交互句柄 |
| 验证入口绑定 | `__Host-xbuilder-account-binding` cookie | `Account-Binding` 请求头 |
| 验证 Account session | `__Host-xbuilder-account-session` cookie | `Authorization: Bearer` 携带的会话凭证 |

Account Web 通过同源 `/api/*` 访问后端，沿用[浏览器绑定](account-hosted-interaction.zh.md#建立浏览器绑定)和[请求来源校验](account-hosted-interaction.zh.md#请求保护与可观测性)。Account WeChat 直接访问 `api.xbuilder.com/account/*`，不携带浏览器 cookie。后端拒绝混用两种入口的凭证。Web 同源代理不转发 `Account-Binding`，API 网关不向跨源浏览器请求开放该请求头。

### 入口绑定

`account_facade_binding` 将[浏览器绑定](account-hosted-interaction.zh.md#浏览器绑定)扩展到不同入口。`account_interaction.facade_binding_id` 引用 `account_facade_binding.id`，并建立索引。交互通过绑定记录确定发起入口，不重复保存绑定值摘要或入口类型。

`account_facade_binding` 和 `account_user_session` 的 `facade_type` 列均为 `smallint NOT NULL`。`0` 表示 `web`，`1` 表示 `wechat`。

主小程序的 Account 模块在首次请求交互或协助认证接口前调用 [`wx.getRandomValues`](https://developers.weixin.qq.com/miniprogram/dev/api/device/crypto/wx.getRandomValues.html) 生成 32 字节安全随机值，以无填充 Base64url 编码后与会话凭证分开保存。同一实例的页面共用一个绑定值，初始化时串行读写。无法生成或保存绑定值时不发起请求。产品模块与 Account 模块共用运行环境，代码和存储属于同一应用的信任边界。

一个入口绑定可以关联多次交互和认证尝试。后端只保存绑定值的摘要，在创建交互或配对成功时建立或续期绑定，沿用[绑定有效期](account-hosted-interaction.zh.md#过期与清理)。登录或轮换会话不更换绑定值。读取或恢复交互必须匹配原绑定和入口类型，不能凭句柄重新绑定。

主小程序创建或恢复交互、配对成功或读取已配对的认证尝试时，根据响应中的 `bindingExpiresAt` 更新原绑定值的过期时间。恢复和读取不续期。请求结果未知时，主小程序保留原绑定值用于恢复。并发响应不缩短有效期，也不覆盖已更换的绑定。绑定过期后，主小程序为新操作生成新的绑定值。

### 会话变更

两个入口沿用[交互的提交条件](account-hosted-interaction.zh.md#提交条件)。每次交互都记录发起时的 `session_version` 和会话 ID。创建、切换或轮换会话时，后端递增入口绑定的 `session_version`。若交互仍在进行，后端只将新的会话版本和会话 ID 写回本次交互。

创建、切换或轮换会话时，后端在[会话变更事务](account-hosted-interaction.zh.md#会话与审计)提交后向发起入口返回新凭证。Account Web 通过会话 cookie 接收。Account WeChat 通过本次操作响应中的 `sessionToken` 接收，必须先保存该凭证，再提交下一步操作。沿用原会话时，响应不含 `sessionToken`。读取或恢复交互不能取回凭证，协助入口也不会收到凭证。发起入口未收到或未能保存新凭证时，用户需要重新登录，不重复创建账号或绑定身份。

Account WeChat 只向交互接口、`GET /account/session` 和 `DELETE /account/session` 提交本入口的会话凭证。主小程序设置中的 Account 模块通过后两个接口查看当前账号和结束当前会话。这两项操作不创建交互，也不使用或清除产品令牌。

后端校验会话的入口类型，不接受产品访问令牌。主小程序串行处理可能变更会话的操作，写入或清除凭证前核对本次请求和原会话，避免迟到的响应覆盖后续登录或退出的结果。

## 授权与回调

浏览器访问授权端点，通过 [HTTP 重定向](https://www.rfc-editor.org/rfc/rfc6749.html#section-1.7)进入 Account Web 并返回接入 app。[微信小程序](#微信小程序接入)通过平台导航传递相同格式的授权 URL 和回调 URL。小程序的导航方式是 XBuilder 与自有 app 之间的约定，不改变 OAuth 协议参数。

### 授权 URL

接入 app 沿用[授权请求](account-hosted-interaction.zh.md#接入-app-发起授权)的 PAR 和 PKCE S256 流程。每次登录的 `state`、PKCE verifier、OAuth client、`redirect_uri` 和业务页面位置都与发起登录的浏览器或应用实例关联。PAR 不增加入口类型、调用方 AppID 或第三方凭证。

使用小程序专用 client 时，接入 app 后端在提交 PAR 和兑换授权码时都通过 `client_secret_basic` 认证。PAR 表单中的 `client_id` 必须与认证使用的 client 一致，兑换授权码时不在表单中重复提交 `client_id`。小程序不持有 client secret 或 PKCE verifier。

PAR 响应包含 `request_uri` 和 `expires_in`。接入 app 将 `client_id` 和 `request_uri` 作为查询参数添加到当前环境的 Account 授权端点，生成完整的授权 URL。

以需要独立授权的小程序内嵌网页为例，接入 app 后端使用[小程序专用 client](#接入配置) 提交 PAR，选用 `https://app.example.com/account/callback` 作为回调地址。生成的授权 URL 如下：

```text
https://api.xbuilder.com/account/oauth/authorize?client_id=zl5FoWK_Daqkhgu6BfuDCw&request_uri=urn%3Aietf%3Aparams%3Aoauth%3Arequest_uri%3AOk-VA0r5PhiV-Zi_8l7dRMsPUAF3xDfsEq1v92EFE8s
```

`request_uri` 是后端返回的不透明引用，不是要打开的地址。入口按查询参数规则解析一次，保留引用原值。

| 入口 | 如何打开授权 URL |
| - | - |
| Account Web | 浏览器访问 `GET /account/oauth/authorize`，后端用 `302` 将浏览器重定向到 `/sign-in` |
| Account WeChat | 主小程序在本地授权页处理该 URL，不向 Web 授权端点发送 HTTP 请求 |

### 创建与恢复交互

两个入口都向 `POST /account/interactions` 提交 `type: "authorize"`、`clientID` 和 `requestURI`。Account WeChat 还必须提交从[本次调用](#打开授权页)取得的 `wechatMiniProgramAppID`，Account Web 不得提交该字段。该字段只用于核对来源，不能指定返回目标。上例中，Account WeChat 提交的请求体如下：

```json
{
  "type": "authorize",
  "clientID": "zl5FoWK_Daqkhgu6BfuDCw",
  "requestURI": "urn:ietf:params:oauth:request_uri:Ok-VA0r5PhiV-Zi_8l7dRMsPUAF3xDfsEq1v92EFE8s",
  "wechatMiniProgramAppID": "wx1234567890abcdef"
}
```

后端根据 `clientID` 查询[登记的应用类型](#oauth-client-登记)，不接受请求指定 `applicationType`。Web 授权端点和 Account Web 只接受 `web` 和 `native` client。Account WeChat 只接受 `wechatMiniProgram` client，且提交的 AppID 必须与登记值一致。授权入口与应用类型不匹配或调用方 AppID 与登记值不符时，后端返回 `400`，不消费 PAR，也不返回回调 URL。

接入 app [只能用同一个 `request_uri` 发起一次授权](https://www.rfc-editor.org/rfc/rfc9126.html#section-4)。两个入口沿用 [PAR 的消费与恢复规则](account-hosted-interaction.zh.md#par-的消费与恢复)。首次创建交互返回 `201`。刷新原授权页时，如果尚未取得句柄，可以在 PAR 有效期内再次提交创建请求。恢复成功时返回 `200` 和原交互。

接入 app 在 PAR 中指定 `ui_locales` 时，Account Web 从 `/sign-in` 的查询参数取得 `uiLocales`，Account WeChat 从创建请求的响应取得 `uiLocales`。若首次响应丢失，后端在恢复原交互的 `200` 响应中仍从有效的 PAR 读取该字段。两个入口都只在首次进入时按偏好顺序选择界面语言，不改写账号的 `preferredLanguage`。

取得句柄后，两个入口都通过 `GET /account/interactions/{handle}` [读取进度](account-hosted-interaction.zh.md#读取进度)，不再提交 `request_uri`。交互路径使用 `handle`，不使用 `id`。两个入口按相同的[操作提交规则](account-hosted-interaction.zh.md#提交操作)设置 `expectedRevision`。

Account WeChat 沿用[自动提交规则](account-hosted-interaction.zh.md#自动提交)，但以小程序实例为单位保存标记。同一实例按交互 `id` 串行检查和更新标记，每个修订号最多自动提交一次。提交 `continueToApp` 还需核实[原调用关系](#恢复原调用关系)。

### 回调 URL

后端以交互中保存的 `redirect_uri` 为基础，保留[已有查询参数](https://www.rfc-editor.org/rfc/rfc6749.html#section-3.1.2)，按 [OAuth 授权响应](https://www.rfc-editor.org/rfc/rfc6749.html#section-4.1.2)的编码规则追加 `code` 或 `error` 以及原 `state`。用户允许和拒绝上述授权请求时的回调 URL 分别如下：

```text
https://app.example.com/account/callback?code=vyTviuMD-2wTUWM3ynuf81i32RA2QeyD9U7Oy4BDiYA&state=b1QNXsYUO0wCWaq_I9EhB7DzU-V8al0QYi95qyGloxM
https://app.example.com/account/callback?error=access_denied&state=b1QNXsYUO0wCWaq_I9EhB7DzU-V8al0QYi95qyGloxM
```

授权交互中的 `continueToApp`、`approve`、`cancel` 和 `returnToApp` 沿用[结果返回规则](account-hosted-interaction.zh.md#结果返回)。只有交互已结束且可以安全返回时，后端才交付回调 URL。后端处理 `continueToApp` 时会复核有效权限。若权限不足，交互进入 `reviewPermissions`，不返回回调 URL。无法确认请求归属或回调地址已不再可信时，只在当前入口显示错误。

| 入口 | 提交方式 | 返回接入 app | 仍需用户操作 |
| - | - | - | - |
| Account Web | 同源表单 | 后端通过 `303` 将浏览器重定向到回调 URL | 后端通过 `303` 将浏览器重定向到原交互页面 |
| Account WeChat | JSON | 返回 `200` 和只包含 `url` 的对象，由主小程序将完整的回调 URL [交还原调用方](#交付与校验回调) | 返回 `200` 和最新交互状态，不返回 `url` |

小程序的操作响应不单独返回 OAuth 参数 `code`、`error` 或 `state`。查询交互、恢复进度和重复提交操作都不能取回已签发的授权码。

接入 app 按[回调参数规则](account-hosted-interaction.zh.md#接入-app)校验响应，再用 `state` 精确匹配仍在等待的登录请求，并核对回调地址。

收到 OAuth 错误时结束本次登录，不兑换授权码。授权成功时，接入 app 使用原 client、PKCE verifier 和提交 PAR 时的 `redirect_uri` 调用 `POST /account/oauth/token`。兑换时的 `redirect_uri` 不包含追加的 `code` 和 `state`。

## 第三方认证

### 认证尝试的数据模型

`account_interaction_attempt` 通过 `interaction_id` 上的唯一索引保证每次交互最多保留一次认证尝试。与认证方式和协助认证有关的字段见下表，其他字段沿用[第三方认证尝试的数据模型](account-hosted-interaction.zh.md#第三方认证尝试)。

| 字段 | PostgreSQL 类型 | 含义 |
| - | - | - |
| `method` | `smallint` | 发起认证时选定的方式，与 `provider` 和 `client_id` 共同确定要使用的第三方应用 |
| `assistance_reference` | `text`，可空 | 协助入口用来定位认证尝试的随机引用，浏览器回调后也用该引用返回协助认证页 |
| `verification_code_hash` | `bytea`，可空 | 配对前保存的校验码摘要 |
| `verification_failures` | `smallint` | 校验码错误次数，创建时写入 0 |
| `helper_binding_id` | `bigint`，可空 | 配对成功时确定的协助入口绑定，引用 `account_facade_binding.id` |
| `callback_url` | `text`，可空 | 创建浏览器认证尝试时确定的固定回调地址，调用 `wx.login` 时为空 |
| `state_hash` | `bytea`，可空 | 浏览器跳转到第三方时生成的一次性 `state` 的摘要，跳转前或使用 `wx.login` 时为空 |
| `consumed_at` | `timestamptz`，可空 | 受理第三方回调或小程序微信凭证的时间，与配对时间无关 |

为非空的 `assistance_reference` 建立唯一索引，为 `helper_binding_id` 建立索引，保留 `state_hash` 的唯一索引。后端按 `method` 确定执行认证的入口和验证方式。直接认证不设置协助引用、校验码摘要或协助入口绑定。

后端使用 `GenerateOpaqueSecret` 生成协助引用。校验码参照 [RFC 8628 的短码示例](https://www.rfc-editor.org/rfc/rfc8628.html#section-5.1)，从 `BCDFGHJKLMNPQRSTVWXZ` 中独立等概率选取 8 个字符，不区分大小写，每次认证尝试最多校验 5 次。后端对协助引用和大写校验码的拼接结果计算摘要。校验码只用于配对，不能代替第三方认证或控制权证明。

`interaction_revision` 记录发起本次尝试后的交互修订号。配对、提交凭证和保存认证结果只更新认证尝试及相关绑定，不改变交互的 `revision` 和 `updatedAt`。

### 选择认证方式

在 `signIn`、`addIdentity` 和 `proveAccountControl` 步骤，`providers` 按登记顺序列出可选的身份提供方，不表示目标账号已绑定哪些第三方账号。每一项沿用 `AccountIdentityProvider` 的 `name`、`displayName` 和 `enabled`，另用非空数组 `methods` 列出当前入口可用的认证方式。`enabled` 仍只表示当前部署是否启用该提供方。单个 `provider`、已绑定账号列表和管理员查看的身份资料不包含 `methods`。

| `method` | 发起入口 | 认证方式 |
| - | - | - |
| `redirect` | Account Web | 在当前浏览器打开微信以外的第三方授权页 |
| `wechatWebsite` | Account Web | 使用微信网站应用扫码登录 |
| `wechatServiceAccount` | Account Web | 在微信内置浏览器中使用服务号网页授权 |
| `wechatLogin` | Account WeChat | 在主小程序中调用 `wx.login` |
| `assistedWeb` | Account Web 或 Account WeChat | 复制链接到系统浏览器，在 Account Web 完成微信以外的第三方认证 |
| `assistedWeChat` | Account Web | 通过 URL Link 打开主小程序完成微信认证 |

后端根据当前步骤、[用户所在的环境](../product/account-facades.zh.md#登录方式与认证方式)和已启用的第三方应用筛选认证方式，不列出没有可用方式的提供方。浏览器信息只用于筛选，不作为认证依据。例如，按照 [Google 对授权浏览器的要求](https://developers.google.com/identity/protocols/oauth2/policies#browsers)，Account Web 在微信内置浏览器中为 Google 提供 `assistedWeb`，不直接打开 Google 授权页。

发起入口在用户选择前说明认证将在何处完成、完成后如何返回。密码登录和使用密码验证账号控制权都在发起入口完成，不创建第三方认证尝试。

### 微信应用配置

网站应用、服务号和主小程序共用身份提供方 `wechat`。后端为三种应用分别配置 AppID 和 AppSecret，不使用接入小程序的 AppID 验证微信身份，也不要求接入 app 提供微信 AppSecret。

| `method` | 使用的应用 | 验证方式 |
| - | - | - |
| `wechatWebsite` | 微信网站应用 | 网站应用登录，使用 `snsapi_login` |
| `wechatServiceAccount` | 已认证服务号 | [网页授权](https://developers.weixin.qq.com/doc/service/guide/h5/auth.html)，使用 `snsapi_userinfo` |
| `wechatLogin`、`assistedWeChat` | XBuilder 主小程序 | 调用 [`code2Session`](https://developers.weixin.qq.com/miniprogram/dev/server/API/user-login/api_code2session.html) 验证主小程序取得的凭证 |

网站应用和服务号都使用 Account Web 的 `/api/identity-providers/wechat/callback`。服务号须将 Account Web 的域名配置为网页授权域名。后端按认证尝试中保存的 `method` 和 `client_id` 选择原配置，不根据回调时的浏览器重新选择。

服务号授权 URL 必须按 `appid`、`redirect_uri`、`response_type`、`scope`、`state` 的顺序编码并附加 `#wechat_redirect`。为满足服务号对 `state` 只含字母和数字的要求，后端将 32 字节安全随机值编码为 64 个十六进制字符，再按原规则保存摘要。

三种微信应用绑定到同一个微信开放平台账号。后端按 [UnionID 机制](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/union-id.html)识别微信身份。缺少 `unionid` 时认证失败，`openid` 只用于对应应用的来源记录和[历史映射](account-hosted-interaction.zh.md#身份查找与来源记录)。[解除绑定](account-hosted-interaction.zh.md#解除绑定)时按身份绑定计数，不按来源记录计数。

`code2Session` 不返回昵称和头像。通过主小程序验证的微信身份在 `authenticatedIdentity` 或 `pendingIdentity` 中的 `displayName` 和 `avatar` 均为 `null`。用户选择[创建账号](account-hosted-interaction.zh.md#创建账号)时，后端提供随机生成的用户名建议和默认头像，`profileSuggestion.displayName` 为 `null`。用户自行编辑昵称前，昵称随用户名变化。

### 发起认证

发起入口提交 `authenticate` 时，`providerName` 取所选提供方的 `name`，`method` 取该提供方的 `methods` 中的一项。后端根据当前步骤确定认证用途。提供方与认证方式的组合无效时，后端返回 `400`。`retryAuthentication` 不接受这两个字段，沿用原尝试的提供方、认证方式和用途。原认证方式不再可用时，后端不在 `actions` 中提供 `retryAuthentication`，用户需改选其他方式。

首次发起认证时，前端根据用户选择的 `method` 决定提交方式，重试时使用当前尝试的 `method`。后端按同一规则校验请求的媒体类型。

| 认证场景 | `authenticate` 和 `retryAuthentication` 的提交方式 | 处理结果 |
| - | - | - |
| Account Web 直接认证 | 同源表单 | 通过 `303` 将浏览器重定向到第三方授权页 |
| Account WeChat 直接认证 | JSON | 返回交互状态，`actions` 包含 `submitWeChatCode` |
| 任一入口请求协助 | JSON | 返回交互状态和本次认证的链接及校验码，发起入口保留原页面 |

使用 `assistedWeChat` 时，主小程序必须已发布 `pages/account/verify` 并具备 [URL Link 生成权限](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/url-link.html)。后端完成初步校验和限流后，在事务外调用 [URL Link 接口](https://developers.weixin.qq.com/miniprogram/dev/server/API/qrcode-link/url-link/api_generateurllink.html)，`path` 指向协助认证页，`query` 只传 `reference`。生成链接失败时不创建或替换尝试。URL Link 只用于打开协助认证页，不建立跨小程序调用关系，也不延长认证尝试的有效期。

无论采用哪种认证方式，后端都在同一事务中复核交互修订号和操作，将交互更新为 `awaitAuthentication`，递增修订号并创建或替换[认证尝试](account-hosted-interaction.zh.md#第三方认证尝试)。事务回滚后，已生成的链接没有对应的有效尝试。

在 `awaitAuthentication` 步骤，`purpose` 表示认证用途，值为 `signIn`、`addIdentity` 或 `proveAccountControl`。`provider` 和 `method` 分别表示本次尝试的身份提供方和认证方式，`attemptExpiresAt` 表示尝试的过期时间。协助认证还返回 `paired`，表示本次尝试是否已绑定协助入口。后端根据 `helper_binding_id` 计算该值。

事务提交后，后端只在发起或重试协助认证的操作响应中返回 `assistance.url` 和 `assistance.verificationCode`。认证链接只携带随机的协助引用，不含校验码、交互句柄、PAR 引用、入口绑定值或会话凭证。发起入口只在当前页面的内存中保留链接和校验码，复制链接时不复制校验码。发起入口得知配对成功或尝试结束后，页面不再展示链接和校验码。

发起或重试协助认证的响应丢失或页面重载后，发起入口重新读取交互，优先检查 `actions` 中是否有[处理认证结果](#处理认证结果)的操作。尝试仍有效且尚无结果时，`paired` 为 `true` 表示可以继续等待。尚未配对且链接或校验码已丢失时，用户可以按 `actions` 重试或改选其他方式，页面不自动替换尝试。

### 协助认证接口

Account Web 的 `/authenticate` 和主小程序的 `pages/account/verify` 通过以下接口协助认证。`reference` 只定位一次认证尝试。协助入口不接收原交互的 `id`、`handle` 或 `revision`，提交操作时也不传 `expectedRevision`。

| 接口 | 职责 |
| - | - |
| `GET /account/authentication-attempts/{reference}` | 读取本次认证的说明、状态和允许的操作 |
| `POST /account/authentication-attempts/{reference}/actions` | 按 `action` 提交协助操作，只更新本次认证尝试及协助入口绑定 |

读取状态或提交 JSON 操作成功时，后端返回 `200` 和本次认证尝试的状态：

- `sourceFacade` 表示发起入口的类型，值为 `web` 或 `wechat`。`interactionType` 沿用原交互的 `type`
- `purpose` 和 `provider` 分别表示认证用途和身份提供方，与发起入口在 `awaitAuthentication` 步骤收到的字段一致
- `status` 表示本次认证的状态，`expiresAt` 与原交互中的 `attemptExpiresAt` 相同
- `actions` 列出协助入口可以提交的操作
- 只有 `authorize` 交互返回 `app`，其中仅包含 `displayName`
- 主小程序配对成功或读取已配对的认证尝试时，响应还包含[入口绑定](#入口绑定)的过期时间 `bindingExpiresAt`

协助入口不接收原交互的 `scope`、账号、第三方身份资料或交互进度。

后端根据当前尝试计算 `status`，不单独存储。已有 `result` 时，认证成功、取消和失败分别对应 `completed`、`cancelled` 和 `failed`。尚无结果时，`consumed_at` 非空表示正在验证（`processing`），否则表示等待认证（`pending`）。

校验码错误次数达到上限或用户在协助入口取消时，后端直接写入失败或取消结果，`consumed_at` 仍为空。

协助认证页只提供 `actions` 中列出的操作。只有原交互仍在等待本次认证、尝试未过期且 `status` 为 `pending` 时，后端才接受以下操作。没有可用操作时，`actions` 为空数组。

| `action` | 适用条件 | 输入与处理 |
| - | - | - |
| `confirm` | 尚未配对，当前入口支持本次认证 | 用 JSON 提交 `verificationCode`，配对成功后返回可用操作 |
| `authenticate` | 浏览器已配对，尚未发起跳转 | 提交同源表单，后端通过 `303` 将浏览器重定向到指定提供方的授权页 |
| `submitWeChatCode` | 主小程序已配对 | 用 JSON 提交本次 `wx.login` 取得的 `code` |
| `cancel` | 已配对 | 用 JSON 提交，只取消本次认证尝试 |

### 协助入口配对

首次打开认证链接时只读取认证说明，不建立绑定或启动认证。Account Web 的 `/authenticate` 可直接打开或从第三方回调返回。缺少有效引用时，页面提示用户回到发起入口，不进入本地登录流程。

配对前，后端按[认证方式的筛选规则](#选择认证方式)检查当前浏览器能否完成指定的第三方认证。若不支持，读取请求返回 `200`，`status` 为 `pending`，`actions` 为空数组。页面不显示校验码输入框，提示用户在受支持的浏览器中打开原链接。

协助认证页展示发起入口、身份提供方和认证用途，说明验证后将在发起入口展示相关账号。原交互为 `authorize` 时，页面仅在用途说明中用 `app.displayName` 标明接入 app。页面提示用户[确认操作由自己发起](https://www.rfc-editor.org/rfc/rfc8628.html#section-5.4)，不要输入他人提供的校验码。

`purpose` 为 `proveAccountControl` 时，页面根据 `interactionType` 说明本次验证的用途。`removeIdentity` 表示解绑前的验证，其他类型表示绑定前的验证。用户不能用待绑定的第三方账号[验证账号控制权](../product/account-hosted-interaction.zh.md#认证方式)，但可以用仍可登录的待解绑账号完成验证。

Account Web 提交 `confirm` 时，后端校验请求来源，忽略浏览器自动携带的 Account session。页面在配对成功后才提交跳转表单。Account WeChat 使用主小程序的绑定值，不提交会话凭证。

提交 `confirm` 时，后端核对协助入口类型、原交互修订号和尝试有效期。对于仍可配对的尝试，后端还要复核当前入口是否支持本次认证。若不支持，返回 `409`，不建立绑定，也不计入校验码错误次数。后端在同一事务中验证校验码、建立或续期入口绑定、记录 `helper_binding_id` 并清除校验码摘要。并发配对最多一次成功。

校验码有误时，后端递增错误次数，不建立绑定。仍可重试时返回 `200` 和当前协助认证状态，本次响应包含 `fieldErrors.verificationCode`，值为 `invalid`。达到上限时，后端清除摘要，将本次尝试记为失败并停用链接，返回 `404`。

配对成功后，只有原协助入口可以凭引用和绑定继续。协助认证页按返回的 `actions` 直接提交跳转表单或调用 `wx.login`。浏览器跳转前，后端复核提供方是否可用，只允许写入一次 `state_hash`。

刷新或重新打开已配对的链接时，页面重新读取状态，不再要求输入校验码，也不自动重复跳转或调用 `wx.login`。

| 重新读取的状态 | 协助认证页的行为 |
| - | - |
| 允许 `authenticate` 或 `submitWeChatCode` | 用户选择继续后，页面提交跳转表单或调用 `wx.login` |
| `status` 为 `pending`，`actions` 只包含 `cancel` | 提示用户在已打开的第三方页面完成认证。无法继续时，回到发起入口重试 |
| `status` 为 `processing` | 不重复提交凭证，提示用户回到发起入口查看进度 |
| `status` 为 `completed`、`cancelled` 或 `failed` | 显示本次认证的结果并提示用户回到发起入口，不提供登录或授权操作 |

协助认证接口沿用[交互接口的错误处理](account-hosted-interaction.zh.md#错误处理)。引用不存在、已停用、已过期或绑定不匹配时返回 `404`，页面引导用户回到发起入口查看进度，不推断认证结果。JSON 操作不再适用时返回 `409`，页面重新读取状态，不重放旧操作。表单发生可恢复的冲突时，后端核对来源和绑定后通过 `303` 返回原协助认证页。

### 凭证验证

浏览器直接认证和协助认证共用[第三方回调](account-hosted-interaction.zh.md#第三方认证)。后端通过一次性 `state` 定位尝试，直接认证核对发起浏览器的绑定，协助认证核对 `helper_binding_id`。Apple 等提供方的跨站 `form_post` 沿用同源中转处理。

保存结果后，后端通过 `303` 将直接认证的浏览器重定向到原交互页面，将协助认证的浏览器重定向到 `/authenticate#reference={reference}`。如果 `state` 已消费但结果未知或未能保存，后端仅在确认原绑定、交互和尝试仍有效时按相同规则重定向，否则直接展示错误。后端不得向协助浏览器返回原交互句柄。

主小程序直接认证时，只有当前 `wechatLogin` 尝试仍有效、尚未受理凭证且没有结果，交互的 `actions` 才包含 `submitWeChatCode`。协助认证时，主小程序以[协助认证接口](#协助认证接口)返回的 `actions` 为准。

用户选择微信认证或完成配对后，主小程序在允许提交凭证时调用 [`wx.login`](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.login.html)。返回的 `code` 是微信登录凭证，不是 Account 签发给接入 app 的授权码。主小程序用 JSON 提交 `submitWeChatCode`，不构造浏览器回调或 `state`。

| 认证方式 | 提交接口 | 请求字段 |
| - | - | - |
| 直接认证 | `POST /account/interactions/{handle}/actions` | `action`、`code` 和调用 `wx.login` 时的 `expectedRevision` |
| 协助认证 | `POST /account/authentication-attempts/{reference}/actions` | `action` 和 `code` |

用户已改选、重试或取消时，主小程序丢弃迟到的凭证，不向新的认证尝试提交。`wx.login` 调用失败或用户在取得凭证前关闭页面时，主小程序在用户返回后重新读取进度。只有仍允许 `submitWeChatCode` 且用户选择继续时，才再次调用 `wx.login`。

第三方回调和小程序微信凭证沿用[相同的事务边界](account-hosted-interaction.zh.md#第三方认证)。后端在事务中核对入口绑定、尝试 ID、交互修订号、认证用途和有效期，仅在 `consumed_at` 和 `result` 均为空时记录受理时间。提交后，后端在事务外按原配置核验凭证，再次加锁复核，确认原交互仍在等待同一次尝试后才保存结果。验证结果未知时不重复提交凭证，用户可以从发起入口重试或改选其他方式。

`submitWeChatCode` 操作完成后，直接认证返回交互状态，协助认证只返回本次尝试的状态。

### 处理认证结果

Account Web 在页面重新可见或从浏览器缓存恢复时读取原交互。Account WeChat 在 `App.onShow` 时只恢复当前授权页对应的交互。用户可以在页面上主动检查结果。到达 `attemptExpiresAt` 时，页面重新读取进度，不轮询协助认证接口。同一修订号下的 `actions` 也可能变化，页面只使用当前交互的最新响应，遇到修订号冲突不重放操作。

在 `awaitAuthentication` 步骤，只有尝试仍有效且 `result` 非空时，后端才在 `actions` 中提供 `continueAuthentication`。发起入口按[自动提交规则](account-hosted-interaction.zh.md#自动提交)处理，只提交 `action` 和 `expectedRevision`。Account Web 处理直接认证结果时使用同源表单，处理协助认证结果时使用 JSON。Account WeChat 始终使用 JSON。

后端复核发起入口的绑定、当前会话、交互修订号、认证尝试和允许的操作，按[原认证用途](account-hosted-interaction.zh.md#身份查找与来源记录)处理结果，在推进交互的事务中删除本次尝试。此操作不改变会话，也不返回 `sessionToken`。

提供方已停用、用户取消认证或验证失败时，交互返回发起认证的步骤。验证控制权失败时保留待处理身份和已确定的目标账号。

### 协助认证的身份资料

后端仅在以下情况下向发起入口返回 `authenticatedIdentity`，供用户核对本次协助认证的第三方身份。该字段与 `pendingIdentity` 共用[第三方身份的展示结构](account-hosted-interaction.zh.md#读取进度)，依次包含 `provider`、`displayName` 和 `avatar`。

| 步骤 | 返回条件 | 展示位置 |
| - | - | - |
| `confirmSignIn` | 通过协助认证登录，且身份已绑定 | 在 `verifiedAccount` 下方注明登录所用的第三方账号 |
| `confirmLink`、`confirmRemoval` | 当前有效的控制权证明来自协助认证 | 在操作对象旁注明用于验证账号控制权的第三方账号 |

处理 `continueAuthentication` 时，后端从本次尝试的 `result` 取得第三方身份资料。登录时沿用 `pending_identity` 中的来源资料，验证账号控制权时将展示资料随 `control_proof` 保存。两者均记录认证方式，展示头像时只使用[预览引用](account-hosted-interaction.zh.md#创建账号)。昵称缺失或头像预览不可用时，对应字段为 `null`。

用于创建账号或待绑定的身份由 `pendingIdentity` 表示。即使两个身份来自同一提供方，验证控制权也不替换待绑定身份。

控制权证明失效、用户重新验证或完成账号操作后，响应不再包含原来的 `authenticatedIdentity`。发起入口按最新响应更新展示，不沿用先前的资料。

### 协助认证结果的有效期

协助认证的结果转为待处理身份时，后端在 `pending_identity` 中保留原尝试的过期时间，并通过 `attemptExpiresAt` 返回。要继续使用该身份，用户须在此期限内完成当前步骤对应的操作：

| 步骤 | 使用该身份的操作 | 过期后省略的字段 | 过期后允许的操作 |
| - | - | - | - |
| `confirmSignIn` | `confirmSignIn` | `verifiedAccount`、`authenticatedIdentity` | `chooseSignInMethod`、`cancel` |
| `resolveIdentity` | `createAccount` 或 `linkAccount` | `pendingIdentity`、`profileSuggestion` | `chooseSignInMethod`、`cancel` |
| `addIdentity` 交互中的 `proveAccountControl` | `authenticate` 或 `proveWithPassword` | `pendingIdentity` | `chooseProvider`、`cancel` |

后端在[提交时](account-hosted-interaction.zh.md#提交条件)复核期限。操作成功后，仍需绑定的身份按[交互期限](account-hosted-interaction.zh.md#过期与清理)保留，不再返回原尝试的 `attemptExpiresAt`。检查用户名、重试头像预览和刷新页面都不改变期限。

待处理身份过期后，后端省略 `attemptExpiresAt` 和表中相应字段。页面发现当前步骤缺少 `verifiedAccount` 或 `pendingIdentity` 时，提示用户重新认证，按 `actions` 提供返回和取消操作。提交依赖过期身份的操作时，后端按[操作冲突](account-hosted-interaction.zh.md#错误处理)处理，页面重新读取进度。

[控制权证明](account-hosted-interaction.zh.md#控制权证明)从认证成功时起算，不因处理结果而续期。

### 并发与清理

写入遵循[交互服务的锁顺序](account-hosted-interaction.zh.md#读取与锁顺序)。需要同时锁定发起入口和协助入口的绑定时，按绑定 ID 升序加锁，再锁定交互和当前尝试。协助入口不能修改原交互的待处理身份、目标账号、会话或授权。

在等待认证、验证凭证或已有结果时，用户可在发起入口按 `actions` 改选、重试或取消。后端在同一事务中删除旧尝试，原链接、校验码和结果随之失效。迟到的回调或验证结果不能写入新尝试。协助入口取消只记录本次认证取消，不等于拒绝向接入 app 授权。

协助引用和校验码随[认证尝试](account-hosted-interaction.zh.md#过期与清理)过期，配对和提交凭证不延长有效期。清理过期绑定时，必须同时确认没有交互或协助认证尝试仍引用该记录。

协助认证页和接口沿用[请求与数据保护规则](account-hosted-interaction.zh.md#请求保护与可观测性)。协助引用、校验码、绑定值、会话凭证和微信凭证不进入日志、监控、审计或分析工具。后端不保存或返回 `session_key`。协助认证本身不产生账号变更。用户在发起入口提交账号操作时，后端在账号变更事务中记录审计。

### 在小程序中绑定已有账号的示例

用户从 XAtom 小程序发起登录，希望将未绑定的微信身份绑定到原来通过 GitHub 登录的 XBuilder 账号。用户在 Account WeChat 中没有有效会话。XAtom 只请求 `account:user:read`，该账号对 XAtom 尚无授权记录，XAtom 也未配置预授权。

本次交互先后包含两次认证尝试：Account WeChat 直接验证微信身份，Account Web 协助验证 GitHub 身份。

| 操作 | 交互修订号 | 当前步骤 |
| - | - | - |
| 创建 `authorize` 交互 | 1 | `signIn` |
| 提交 `authenticate`，选择 `wechatLogin` | 2 | `awaitAuthentication` |
| 提交 `submitWeChatCode`，后端保存认证结果 | 2 | `awaitAuthentication` |
| 自动提交 `continueAuthentication`，后端查明微信身份未绑定 | 3 | `resolveIdentity` |
| 提交 `linkAccount`，`targetSource` 为 `authentication` | 4 | `proveAccountControl` |

用户选择通过 GitHub 验证账号控制权。Account WeChat 向 `POST /account/interactions/{handle}/actions` 提交：

```json
{
  "action": "authenticate",
  "providerName": "github",
  "method": "assistedWeb",
  "expectedRevision": 4
}
```

交互进入 `awaitAuthentication`，修订号为 5。本次响应的 `assistance` 如下：

```json
{
  "url": "https://account.xbuilder.com/authenticate#reference=GF93KaNSY0bsAH9egRzSgOBZhVv4YBtabGwuW4n4AYA",
  "verificationCode": "VFKQWXRP"
}
```

用户在系统浏览器中打开认证链接。Account Web 从 URL 片段取得 `reference`，通过同源代理调用 `GET /account/authentication-attempts/{reference}`，取得本次认证的说明：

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

用户核对请求方和用途并输入校验码后，Account Web 向 `POST /account/authentication-attempts/{reference}/actions` 提交：

```json
{
  "action": "confirm",
  "verificationCode": "VFKQWXRP"
}
```

配对成功后，Account Web 向同一接口提交 `action=authenticate` 表单，浏览器跳转到 GitHub。认证成功后，原交互修订号仍为 5。用户回到 Account WeChat，页面读取进度，发现 `actions` 包含 `continueAuthentication`，自动向原交互提交：

```json
{
  "action": "continueAuthentication",
  "expectedRevision": 5
}
```

后端根据已绑定的 GitHub 身份确定目标账号并生成控制权证明。交互进入 `confirmLink`，修订号为 6。页面展示待绑定的微信账号（`pendingIdentity`）和目标 XBuilder 账号（`targetAccount`），并注明用于验证的 GitHub 账号（`authenticatedIdentity`）。

用户确认绑定后，后端创建会话，将交互修订号递增到 7，并按[用户授权规则](account-hosted-interaction.zh.md#用户授权与授权码)确定下一步。Account WeChat 保存新会话凭证并核实原调用关系后，按响应中的 `step` 继续：

- 本例中，`step` 为 `reviewPermissions`，由用户决定是否允许 XAtom 查看账号资料
- 如果管理员已为 XAtom 配置 `account:user:read` 预授权，`step` 为 `completeAuthorization`，Account WeChat 自动提交 `continueToApp`

## 微信小程序接入

### 打开授权页

跨小程序授权时，用户在接入小程序中点击登录，打开 XBuilder 主小程序的授权页。全屏打开时调用 [`wx.navigateToMiniProgram`](https://developers.weixin.qq.com/miniprogram/dev/api/navigate/wx.navigateToMiniProgram.html)，具备[半屏调用关系](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/openEmbeddedMiniProgram.html)时也可以调用 [`wx.openEmbeddedMiniProgram`](https://developers.weixin.qq.com/miniprogram/dev/api/navigate/wx.openEmbeddedMiniProgram.html)。两者都使用预先配置的主小程序 AppID 和页面路径，通过 `extraData.url` 传递完整的授权 URL。

不满足半屏打开条件时，微信可能改为全屏打开。主小程序只在本次进入参数的 `apiCategory` 为 `embedded` 时按半屏展示。用户取消跳转时，接入小程序结束本次登录请求，不将其视为用户拒绝授权。

| 调用方式 | 调用方 AppID 和授权 URL 的来源 |
| - | - |
| 跨小程序 | 只有[本次进入事件](https://developers.weixin.qq.com/miniprogram/dev/api/base/app/life-cycle/wx.getEnterOptionsSync.html)的场景值为 `1037` 时，才读取 `referrerInfo.appId` 和 `referrerInfo.extraData.url` |
| 主小程序内部 | 从产品模块或[网页宿主](#小程序内网页)保存的本地登录请求取得授权 URL，调用方为主小程序自身的 AppID |

Account WeChat 只接受当前环境配置的 HTTPS 授权端点。主机、端口和路径必须与配置一致，不能包含用户信息或片段。查询参数只能有 `client_id` 和 `request_uri`，各出现一次且值非空。校验失败时在本地拒绝，不打开外部网页。

主小程序不能从授权 URL 取得调用方 AppID，也不能把缺少来源的外部请求当作内部请求。Account 后端将主小程序提交的 AppID 与[登记值](#接入配置)核对，但不能仅凭请求正文或入口凭证验证微信的调用关系。主小程序负责核对平台提供的来源和实际返回对象。

### 恢复原调用关系

主小程序按交互句柄保存调用方式、调用方 AppID 和原授权 URL 的摘要。内部调用还要关联发起请求的模块或网页。即使两次请求来自同一小程序，也要分别保存，不能用最近一次进入的参数覆盖原记录。交互结束且不再需要返回结果时，主小程序清除对应记录。

用户从系统浏览器返回后，主小程序凭原句柄和绑定继续交互，不再使用 `request_uri`。能否向接入 app 返回结果取决于原调用关系是否仍然有效：

- 跨小程序调用时，`wx.getEnterOptionsSync` 返回的最近一次进入参数必须匹配原场景值、调用方 AppID 和授权 URL 摘要。仅凭缓存的 AppID 或仍在栈中的页面无法确定返回对象
- 内部调用时，发起授权的本地请求及接收结果的模块或网页必须仍然有效，不使用跨小程序返回接口

后端的 `actions` 不反映微信的调用关系。主小程序在展示操作和提交请求前都要核实原调用关系。无法核实时：

- 页面不列出权限，也不提供或提交 `continueToApp`、`approve` 或 `returnToApp`
- 在 `signIn` 步骤，页面使用 XBuilder 标识，即使已有会话也不显示“继续”按钮
- 在 `completeAuthorization` 步骤，主小程序不记录自动提交标记
- 交互仍在进行时，用户可按 `actions` 继续账号操作或通过 `cancel` 结束交互。主小程序不向无法确认的调用方返回任何结果，包括取消结果

跨小程序调用关系丢失后，主小程序引导用户回到原小程序。对于仍在进行的交互，提示中的 `app.displayName` 指接入 app，不一定是宿主小程序的名称。重新打开原授权页时：

1. 接入小程序确认仍在等待本次回调，且内存中的原授权 URL 未超过接入 app 后端返回的有效期。
2. 主小程序核对本次进入的场景值、调用方 AppID 和授权 URL 摘要。匹配后，凭原句柄和绑定调用 `GET /account/interactions/{handle}`，不重新提交 `request_uri`。

原交互仍在进行时，主小程序按最新步骤和自动提交标记继续。如果仍处于 `signIn` 步骤，主小程序等待用户选择账号或登录方式。

原交互已结束时，主小程序只在允许 `returnToApp` 且原调用关系可信时提供返回错误的选项。如果无法恢复原交互，也无法返回结果，主小程序提示用户回到接入小程序重新发起登录，不生成新的回调 URL。

### 交付与校验回调

主小程序收到 `url` 后，在交付前再次核对原调用关系。调用关系已改变或返回失败时，主小程序不将结果转交给其他调用方，Account 后端也不重发授权码。

跨小程序返回时，主小程序调用 [`wx.navigateBackMiniProgram`](https://developers.weixin.qq.com/miniprogram/dev/api/navigate/wx.navigateBackMiniProgram.html)，通过 `extraData.url` 原样返回回调 URL。该接口只能返回上一个小程序，不能指定接收方。接入小程序在 `App.onShow` 中检查场景值和 `referrerInfo.appId`。只有场景值为 `1038` 且来源是 XBuilder 主小程序时，才读取 `referrerInfo.extraData.url`。

内部调用由主小程序将回调 URL 交给原产品模块或网页宿主。两种调用方式都由接入 app 按[回调 URL 的校验规则](#回调-url)核对响应参数。除追加的响应参数外，回调地址及原有查询参数必须与匹配请求保存的 `redirect_uri` 完全一致，不能替换为同一 client 登记的其他地址。

校验通过后，接入 app 将完整 URL 交给本次请求对应的原生登录模块或业务网页。校验失败时不打开该地址，不改用其他返回通道，也不清除其他请求。

授权 URL 和回调 URL 不写入小程序持久存储、分享内容、日志或分析工具。回调 URL 只在本次交付期间保留在内存中，不写入小程序页面路径。

### 小程序内网页

宿主小程序与网页属于同一产品时，产品后端可以使用已有的产品登录态为受信网页建立产品会话。网页需要独立授权时，宿主为该页面预先配置允许的 OAuth client 和回调地址，回调地址必须与网页同源。网页所属的接入 app 后端使用登记了宿主 AppID 的 client 提交 PAR。

1. 网页通过 [`wx.miniProgram.navigateTo`](https://developers.weixin.qq.com/miniprogram/dev/component/web-view.html) 打开宿主的原生登录页，将授权 URL、该 URL 的过期时间、`state` 和选定的 `redirect_uri` 分别编码为导航参数。
2. 宿主核对原生页面栈、`web-view` 实例和受信业务域名，校验授权 URL，并将其中的 `client_id` 和网页提供的 `redirect_uri` 分别与原页面的配置精确匹配。
3. 宿主在内存中为原实例保存授权 URL 及其过期时间、`state` 和回调地址，只将授权 URL 交给 Account WeChat。XBuilder 主小程序打开本地授权页，其他宿主由用户点击发起跨小程序调用。
4. 宿主按[小程序回调规则](#交付与校验回调)校验响应，确认原网页仍在对应的 `web-view` 中，再在该实例中打开回调 URL。网页读取回调参数后立即从页面 URL 中移除这些参数，与自己的后端独立校验请求并完成登录。宿主不接收网页的 PKCE verifier、client secret 或产品令牌。

导航参数和 `bind:load` 事件中的地址不能单独证明网页来源。无法确认原网页或请求关联时，宿主不向其他页面返回结果。网页可以向自己的后端查询登录结果，不能依赖 `postMessage` 实时通知。宿主未接入时，用户须先在系统浏览器中打开业务网页，再按 Web 接入方式发起新请求。

## 接入 app 的登录请求

接入 app 用自己的登录请求关联业务页面和 OAuth 回调，不持有交互句柄，也不向 Account 查询授权进度。接入小程序重新打开授权页后，如果仍未收到匹配的回调，登录请求继续等待。接入小程序不能根据导航结果推断交互是否已结束或用户是否拒绝了授权。

用户在接入 app 中取消或重新发起登录时，接入 app 停止接受原请求的回调。重新发起登录时，接入 app 使用新的 `state` 和 PKCE verifier 提交 PAR。用户在收到回调前关闭系统认证窗口时，原生应用也停止接受本次请求的回调。

### 请求与回调的关联

XBuilder Web 沿用[浏览器接入方式](account-hosted-interaction.zh.md#接入-app)，由当前标签页保存请求关联和 PKCE verifier。XBuilder 主小程序的原生页面和需要独立授权的 XBuilder 业务网页通过 XBuilder 后端发起登录。后端按接入方式选用预先配置的 client、权限和回调地址，保管 client secret 和 PKCE verifier。

XBuilder 后端在现有 Redis 中暂存小程序登录请求，将请求绑定到发起登录的实例。业务网页使用同源的产品会话或浏览器绑定，原生页面使用产品模块私有的随机绑定值。两者都独立于 Account 的入口绑定。请求标识只用于定位记录，不能单独用于取得登录结果。

| 操作 | XBuilder 后端的处理方式 |
| - | - |
| 准备登录 | 保存请求绑定、client、回调地址、`state` 和 PKCE verifier。提交 PAR 后向原实例返回请求标识、授权 URL 及其有效期、`state` 和回调地址 |
| 处理回调 | 复核请求绑定、回调地址和 `state`，只接受仍在等待的请求。收到 OAuth 错误时结束请求，保留已有登录态 |
| 兑换授权码 | 将请求从等待回调改为正在兑换。只有更新成功的实例才调用令牌接口，兑换成功后保存本次登录结果 |
| 恢复登录 | 向原实例返回已保存的结果。仍在兑换时返回当前状态，授权码兑换结果未知且超过兑换期限时要求重新发起登录 |
| 取消登录 | 结束本次登录请求，不通过 Account 接口取消交互 |

前端按请求保存登录成功后的目标页和取消或失败后的返回页，不从回调参数读取。授权 URL 只能在 PAR 有效期内使用。等待回调的期限要覆盖临近 PAR 到期时创建的交互及其[结果保留期](account-hosted-interaction.zh.md#过期与清理)。

多个后端实例通过 Redis 的[原子操作](https://redis.io/docs/latest/interact/programmability/eval-intro/)按请求的当前状态更新记录。如果保存结果前请求已取消、已被替换或已过期，后端撤销本次兑换取得的令牌。登录已完成时，用户通过退出登录结束产品登录态。请求记录丢失或过期后，后端不根据回调重建请求或重新兑换授权码，已建立的产品登录态不受影响。

### 令牌与登录结果

XBuilder 使用 [Account-issued token model](../product/account.zh.md#自有-app)。通过小程序专用 client 登录时，XBuilder 后端向原实例返回 `clientID`、访问令牌和到期时间。Account 签发了刷新令牌时，后端一并返回。其他接入 app 可以采用 App-owned session model，由自己的后端保管令牌，只向前端返回产品会话。

XBuilder 网页在 `gui/src/stores/user/signed-in.ts` 中随登录凭证保存 `clientID`，主小程序的产品模块也保存该标识。刷新和撤销令牌时使用原 client，不根据当前页面所在的环境推断。Web client 沿用 `gui/src/utils/oauth`，小程序专用 client 由 XBuilder 后端调用 `POST /account/oauth/token` 和 `POST /account/oauth/revoke`。

XBuilder 后端对临时保存的 PKCE verifier 和令牌加密。不再需要兑换授权码时立即清除 verifier。登录结果最多保留到本次访问令牌过期，恢复时不重新计算到期时间。登录请求被替换或取消、用户退出登录或令牌轮换后，后端清除对应的临时结果，前端不再接受迟到的响应。

## 数据迁移与发布

迁移前按部署环境核对已有 client 的接入用途和应用类型，包括已停用的 client。不能仅凭 HTTPS 回调地址区分 Web 应用和原生应用。用途不明、两类应用共用同一 client 或配置不符合登记要求时，须先确认用途、拆分登记或修正配置，再执行迁移。

停止旧版本读写后，在一个显式事务中完成以下迁移。新增的非空列在回填后设置 `NOT NULL`，不保留数据库默认值。

- 已有会话的 `facade_type` 回填为 `web`
- 用户授权 client 的 `application_type` 按核对结果回填为 `web` 或 `native`，仅用于 app 自主访问的 client 保留 `NULL`。所有已有 client 的 `wechat_mini_program_app_id` 均为 `NULL`

首次部署交互服务时，按[数据库迁移步骤](account-hosted-interaction.zh.md#数据库与配置)建表，直接使用本文的[入口绑定](#入口绑定)和[认证尝试数据模型](#认证尝试的数据模型)。

如果已有 `account_browser_binding` 表，则在回填会话和 client 的同一事务中迁移已有数据：

- 将 `account_browser_binding` 更名为 `account_facade_binding`，将 `account_interaction.browser_binding_id` 更名为 `facade_binding_id`，保留外键和索引。已有绑定的 `facade_type` 回填为 `web`
- 已有微信认证尝试的 `method` 回填为 `wechatWebsite`，其他提供方回填为 `redirect`，`verification_failures` 均回填为 0。将 `callback_url` 和 `state_hash` 改为可空列

迁移后同步切换后端、管理台和 Account Web。已打开的旧版页面需要重新加载后再选择认证方式。已有账号、身份绑定、用户授权和令牌不需要迁移。

XBuilder Web 读取到缺少 `clientID` 的旧登录凭证时，清除本地凭证并提示用户重新登录，不尝试用其他 client 刷新或撤销令牌。

同一环境的后端实例使用一致的第三方应用配置。启用小程序授权前，按[平台要求](../product/account-facades.zh.md#平台要求)核实接入条件，配置主小程序的请求域名并发布授权页。内嵌网页的域名须在宿主小程序的业务域名列表中。协助认证页已发布且主小程序具备 URL Link 生成权限后，Account Web 才提供 `assistedWeChat`。

## 验证

| 范围 | 关键用例 |
| - | - |
| Client 登记 | 区分使用 HTTPS 回调的 Web 应用和原生应用，校验应用类型、调用方 AppID 和回调规则的组合，拒绝修改应用类型或调用方 AppID |
| 回调地址 | 只有原生应用可在 PAR 中指定不同的回环 IP 端口，兑换授权码时端口必须与 PAR 一致，只有 Web 应用可使用预览规则 |
| 交互与会话 | 迁移后恢复 Web 交互并复用会话，分别退出产品和 Account 会话，同一实例并发登录、切换账号和退出，拒绝跨实例接管交互或混用凭证 |
| 认证方式 | 按入口和环境筛选方式，在不支持认证的浏览器中打开链接后仍可换用支持的浏览器配对，按所选方式提交表单或 JSON，切换配置后不改用其他应用验证凭证 |
| 协助认证 | 并发配对、校验码错误次数达到上限、配对响应丢失、回调中断、取消后收到回调、重试后收到旧微信凭证、修订号不变时更新可用操作。处理 `continueAuthentication` 时，若提供方已停用，交互返回发起认证的步骤 |
| 身份核对 | 自动处理不延长待处理身份的有效期。验证控制权不进入 `confirmSignIn`，同一提供方的验证身份和待绑定身份分别展示。证明失效或重新验证后，更新进度时清除旧身份 |
| 登录确认 | 使用已绑定的身份登录时，直接认证和协助认证都进入 `confirmSignIn`，只有协助认证返回 `authenticatedIdentity`。恢复交互不自动确认登录 |
| 身份与绑定 | 三种微信应用识别同一身份，缺少 `unionid` 时认证失败，验证控制权不替换待绑定身份，解绑时按绑定计数 |
| 授权与返回 | 入口或调用方不符时不消费 PAR，同一会话向不同 app 授权，同一 app 的多个 client 共用预授权配置和用户授权，回调地址移除后重新登记，回调参数重复或缺失 |
| 调用关系 | 区分同一小程序发起的不同请求。调用关系丢失时不展示权限，也不记录 `continueToApp` 的自动提交标记。恢复后按最新步骤继续，不自动选择账号。授权码已签发但交付失败时不重发。PAR 过期后仍可凭句柄继续交互，但接入小程序不再打开原授权 URL |
| 产品登录 | 关闭系统认证窗口后收到迟到的回调、原网页被替换、重复回调、取消与兑换并发、响应丢失后恢复登录结果，以及按原 client 刷新和撤销令牌 |

在关闭调试的移动端和桌面端微信客户端上验证入口绑定值的生成与保存、主小程序内部调用、跨小程序全屏和半屏调用、内嵌网页授权及往返系统浏览器的协助认证，覆盖半屏不可用时的全屏行为。
