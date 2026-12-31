# @magpie-community/opencode-trae-auth

[English](README.en.md) · **简体中文**

> **本地定制版 `0.2.114-credits.1`**：基于上游 `0.2.114`，保留 `credits_first` 积分优先开关（开启时企业席位先走消费者网关扣 Credits，计费主机全函数 `5900000` 才回落控制台 v5；关闭时沿用上游 0.2.104+ 的 `seatVia` / 控制台 v3 回落与 403 防误报）。英文原版见 [README.en.md](README.en.md)。

两个 provider，一个包：**Trae CN**（trae.cn，字节跳动的 AI IDE，provider id 为 `trae-cn`）与 **Trae Global**（trae.ai，国际版部署，provider id 为 `trae-global`）。各自用自己的 Trae 账号登录，方式与 IDE 一样，并发出自己的模型请求。免费档同样可用。

两者是相互独立的服务 —— 域名不同、客户端编目不同、模型列表几乎不重叠 —— 所以它们是两个 provider 而不是一个设置项。它们共用同一份实现：请求、流式与工具调用机制是同一套代码，每个区服只是一张表（主机、客户端、版本、用量页、回退模型、错误码），位于 `index.mjs`。对这套机制的修复两边都会生效。

| Provider id | 登录到 | 端点 |
|---|---|---|
| `trae-cn` | Trae CN（trae.cn） | `api.trae.cn`、`trae-api-cn.mchost.guru` |
| `trae-global` | Trae 国际版（trae.ai） | `growsg-normal.trae.ai`、`coresg-normal.trae.ai`（SG）/ `coreva-normal.trae.ai`（US） |

> **实验性（两者皆是）。** CN 协议是照着两个开源中转 [wangqi233/trae2api](https://github.com/wangqi233/trae2api) 与 [autumnsentiment/Trae2api-cn](https://github.com/autumnsentiment/Trae2api-cn) 摸索出来的，国际版协议来自这两个中转的区服表。两者都没有在这里针对真实账号运行过：Trae CN 完全没有试过，Trae Global 只在 SG 区的一个 Free 账号上试过 —— 没有 Pro 账号，也没有 US 账号。付费账号的行为（套餐会列出哪些模型、额度如何显示）是按界面的形态实现的，并未在真实账号上确认。如果出问题，请开 issue 并附上 magpie 显示的错误。

## 登录

个人账号用 **Trae CN 账号（浏览器）** 或 **Trae Global 账号（浏览器）** 登录；企业席位有它自己的方式（见下文「企业（SaaS）账号」）。插件打开对应区服的授权页（`www.trae.cn/authorization` 或 `www.trae.ai/authorization`，IDE 的客户端 `ono9krqynydwx5`）。在那里登录并允许授权，页面随后把浏览器带回 `http://127.0.0.1:<port>/authorize` 回调 —— 它不接受其他任何形式的回调。回调携带账号的 Cloud-IDE-JWT、refresh token 和账号信息。不需要把任何内容粘贴回来。

一个区服的账号不能登录另一个区服：trae.cn 的账号不是 trae.ai 的账号。

登录时插件会为该账号创建设备，并把它报给授权页：`device_id` 与 `machine_id`（Trae CN 为 64 位十六进制，Trae Global 为 32 位十六进制）。此后每个请求都发送同一个设备。中转方观察到每次请求都换新设备时请求会被丢弃。Trae CN 的 `device_id` 自 0.2.71 起是 15 位数字，这是客户端设备服务注册的形态，配 64 位十六进制的 machine id；Trae Global 保持 19 位数字与 32 位十六进制。0.2.71 之前插件生成 16 位 id 与 32 位十六进制 machine id（0.2.16 之前为 19/32），而 Trae CN 的模型主机会对这些返回 4011（显示为 429），同一账号在官方 app 里却正常。2026-12-11 的一次对照实验 —— 同一账号、同一小时、不装客户端 —— 显示全新的 15/64 登录让 `llm_utils_chat` 返回 200，全新的 16/32 登录在两个主机上（明文与加密）都返回 4011，因此**不需要安装 Trae 客户端**。不过设备形态并非唯一决定因素：在另一个账号上（plugins#2409）全新的 15/64 登录同样收到 4011，试过的每个设备都如此，而官方 app 在同一分钟却能正常使用；还有一台机器上多个 16/32 登录可用而另有被拒（#2358）。这种情况插件会说什么见「错误」。以旧 16/32 形态存下的 auth 原样保留，因为续期与它绑定，且不会被登出，所以仍能用的旧 auth 不会被打断。它的聊天就用存下的设备发问。在模型主机对它返回 4011 之后，同一请求会再用由它派生出的稳定 15 位 id + 64 位十六进制 machine id 问一次，一旦成功，该账号此后的聊天就用这个设备。在其上收到 1001 则按原设备的 4011 处理，后续聊天回到原设备，不再这样尝试。重新登录才会更换 token 被签发时的设备。所有设备都被拒的账号随后会走 Trae CN 的 agent task（见下文）。每日签到使用 15 位 id（设备本身已有 15 位则直接用，否则由它派生一个；见「每日签到」）。

### 企业（SaaS）账号

每个 provider 都有第二种方式：**Trae CN 企业账号（浏览器）** 或 **Trae Global 企业账号（浏览器）**，自 0.2.46 起。它打开该区服企业控制台自己的授权页（`console.enterprise.trae.cn/authorization` 或 `console.enterprise.trae.ai/authorization`），参数和回调与其他方式相同，唯独带 `auth_from=trae`（自 0.2.87 起；在迁移后的 DoubaoTeam/DoubaoFlagship 企业套餐上 `auth_from=solo` 会被拒绝，提示「TraeWork 已升级为全新的 TRAE」，#2823）。在那里席位用它的 TRAE 企业邮箱和密码、Doubao/飞书 标签页或公司的 SSO 登录。自 2026 年 11 月起 trae.cn 自己的页面会把未登录的浏览器送到 Doubao/飞书 账号登录（accounts.doubao.com），那里没有通往企业席位的入口，所以在那重新登录的企业账号不被识别（@yalifesign on X）。控制台的页面会回调 `userJwt`、`userInfo`、`refreshToken` 和 `host`（它的 Api 主机），按下文读取；没有给出 host 的回调按控制台席位处理。这是从控制台的页面代码读出来的；**未在真实企业席位试过**。

自 0.2.10 起授权页也提供 Trae 的企业（SaaS / SSO）登录；之前插件会让页面隐藏它（`hide_saas_login`），所以企业订阅只能按个人账号登录。登录为账号指明的 host，只要它是 Trae 自有域名（`trae.cn`、`trae.ai`、`mchost.guru`）上的 https 主机就保留：不是消费站点自有（`www`、`api`、`grow…`）的模型主机将接手该账号的模型请求，回调指明的 token 主机（`authHost`）接手它的续期。其他 host 都被忽略，改用消费主机，与个人账号一样。账号的 tenant 与登录类型字段随登录一起保留；没有任何地方发送它们。

**未在真实企业账号上试过。** 企业登录会返回哪些 host 和字段尚不清楚；如果你的不工作，请开 issue 并附上登录页显示的内容。

后来从一个企业登录看到它把 `console.enterprise.trae.cn` 作为账号的 host，用量也是从那个控制台读的（见「用量」）。tenant 和登录类型字段仍然保留、从不发送。

这样的席位在那个控制台上聊天，聊天会消耗席位额度池。并非每个租户的控制台都接受聊天：回答 4245 的控制台会给账号打上标记，此后它就在消费网关上聊天，用同一个登录但花登录自身的 credits（#1127、#1155）。

国际版部署也有企业控制台，位于 `console.enterprise.trae.ai`，同样的读取也在那里进行 —— **尚未验证**，见「用量」。

### 国际区服的区域

Trae Global 有两个部署。登录返回的 `AIRegion`（或像 `api-us-east.trae.ai` 这样的 US auth host）选择 US 部署；其他都用 SG 部署。US 账号的模型请求发往 `coreva-normal.trae.ai`，用量页用 `api-us-east.trae.ai`；SG 账号用 `coresg-normal.trae.ai` 和 `api-sg-central.trae.ai`。无需任何配置：区域随保存的登录一起携带。

### 从文件导入账号

自 0.2.90 起，magpie 可以从 JSON 文件导入账号，不必走浏览器：在 provider 上用 **从文件导入账号…**，或 `magpie accounts import trae-cn <file>…`（以及 `trae-global`）。该钩子是 magpie 的 `auth.import`；OpenCode 没有。

文件是 Trae 账号的 JSON 导出：一个列表、带 `accounts`（或 `bundle.accounts`）的对象、单个账号对象，或 magpie 自己的 `plugin-auth.json`（只读取 provider id 下保留的条目，`trae-cn` / `trae-cn#…`，因此其他 provider 的 token 不会被发给 Trae）：

```json
{
  "accounts": [
    {
      "name": "账号516",
      "token": "<Cloud-IDE-JWT>",
      "refreshToken": "…",
      "deviceId": "",
      "machineId": "",
      "enabled": true,
      "cookies": [ … ]
    }
  ]
}
```

- `token`（或 `access` / `accessToken` / `access_token`）是账号的 Cloud-IDE-JWT；`refreshToken`（或 `refresh` / `refresh_token`）是它的 refresh token。只有 refresh token 的条目会像旧登录页那样在 `/cloudide/…` 换成一对 token。`name`（或 `accountId` / `screenName` / `nickname` / `email`）给账号起标签；uid 是 JWT 的 `data.id`，其到期时间是 JWT 的 `exp`，无论文件怎么说。
- **Trae 续期时会消耗 refresh token。** 导入会立即续期账号，所以文件来源的那个工具可能得把这个账号重新登录一次。没有被尝试的账号（见下一点）保留它的 token。
- 一次最多接收 100 个账号，且在 100 秒之后不再开始新的；最后的结果会说明还剩多少要自行导入。
- `cookies` 不保留：它们所属的 host（`trae.cn` 或 `trae.ai`）只说明账号属于哪个区服，把文件放在另一个 provider 下导入会得到一个指明正确 provider 的失败结果。导出里标了 `enabled: false` 的条目被略过，同一文件里重复出现的同一账号只导入一次。
- 每个账号在导入时都会得到新设备与其 ECDSA P-256 密钥对，正如浏览器登录会做的那样（Trae CN 为 15 位设备 id 与 64 位十六进制 machine id，Trae Global 为 19 与 32）。来自 magpie 导出的条目若已携带自己的设备与密钥，则沿用。
- 仍然有效的 token 会像浏览器登录绑定那样绑到新设备上（`/trae/api/v3/oauth/ExchangeToken`，带其密钥签名的 `DeviceProof`）；Trae 不接受时，token 原样保留。已过期（或临近过期）的 token 会先续期：站点允许时绑到其设备上，否则在 `/cloudide/api/v3/trae/oauth/ExchangeToken`，因此失效的 refresh token 会得到带 Trae 原话的失败结果。Trae Global 没有绑设备的 exchange：它过期的 token 在 `/cloudide/…` 续期。
- `auth.same` 按 Trae 用户 id（`uid`）匹配两次登录，所以导入一个已通过浏览器登录的账号（或再次导入它）会原地更新该账号，保留它原来的名字。同一 id 的个人账号与企业席位仍是两个账号。

## 请求

聊天补全（`@ai-sdk/openai-compatible`）被翻译为 IDE agent 的 `POST https://trae-api-cn.mchost.guru/api/agent/v3/llm_utils_chat`：

- **请求：**
  - 消息以 `{role, content: [{type: "text", text}]}` 发出。
  - 模型以 `config_name` 和 `model` 发出；若该 function 的模型列表为它命名了 `__dev` 模型，`model_name` 就是那个 `__dev` 模型。
  - function 是模型列表里含有该模型的那个，优先取为其命名了 `__dev` 模型的第一个（顺序为 `chat_v3`（经典 IDE 的）、`solo_work_lite`（SOLO 的 Work 模式）、`solo_agent`（TRAE agent 的）、`solo_agent_lite`、`solo_coder`（SOLO 的 coder 名册）、`builder_v3`（Trae IDE 的 Builder）、`builder`（其默认 agent））。如果 Trae 回答 4001、4023 或 1005，插件会把其余 function 各试一次并记住成功的那个。
  - `session_id` 是该会话的 id，正如 IDE 每个会话保留一个：即 magpie（或 OpenCode）给该请求命名的 session，否则是聊天的第一条用户消息（后续每一轮都会重复它），再结合请求所用的账号。Trae 用它来计数一个会话，所以每个请求都用新 id 会让一次需要多步的用户发送（回传一次工具结果、一次重试、另一个 function 作答）各自成为一个会话 —— 用量详情里出现多行、都没有标题。一个会话由两个账号回答（magpie 在其中途故障转移或轮换）时就会有两个名字、算作两个会话，这样 Trae 永远不会把一个账号的会话当成另一个账号的；代价是这样的会话两部分都失去了合并的那一行。该 id 是加盐哈希，不含它由什么文字生成的信息；盐是本机自己的、只生成一次并保存在 `~/.config/magpie/trae-session-salt`（`MAGPIE_TRAE_SESSION_SALT` 可指定另一个文件），所以 magpie 重启插件（任何更新）后会话仍保持它的 `session_id`。如果该文件读不到或建不了，插件每次运行各自有一个盐，和 0.2.32 之前一样。`request_id` 是请求自己的，每个请求都是新的。
  - `conversation_id` 就是同一个会话，用的是 IDE 自身客户端发送它的名字：Trae CN 3.4.38 的 agent（libharness）在发往 `llm_utils_chat` 的请求里把它和 `session_id`、`access_type`、`metadata`、`scene_params`、`usage`、`queue_id`、`request_seq`、`is_remote_req` 放在一起。Trae 的客服在日志里找请求时会向报告者点名要它，而没有命名任何会话的请求，它无法视为任何会话的一部分 —— 会被记作无名的一次性请求，这就是用量详情里显示的样子。它就是上面 `session_id` 指定的那个会话，所以就是那个 id，而不是另一个新 id（再有一个会让 Trae 把一个会话读成两个）。
- **请求头：** TRAE SOLO CN 0.1.69 的（`x-ide-version`/`x-app-version` 为 0.1.69，version code 20260917；Trae 只会把模型提供给足够新的客户端）：`Authorization: Cloud-IDE-JWT …`、`X-Cloudide-Token`、`x-app-id`、设备相关头和 `x-uid`。只有 Trae CN IDE 的列表里才有的模型，会以那个 IDE 的身份询问（3.4.30，20261201；见下文）。
- **回答：** Trae 始终用自己的 SSE 事件作答：
  - `output` 给出 `response`/`content` 与 `reasoning_content`/`reasoning`。`message`、`delta` 或没有名字的事件下的文本也是回答的一部分。
  - `token_usage`、`done` 与 `error` 分别标记用量、结束与失败。`token_usage` 说明的 prompt 缓存读写（`cache_read_input_tokens`、`cache_creation_input_tokens`）以这些名字写上去，`reasoning_tokens` 写为 `completion_tokens_details.reasoning_tokens`。DeepSeek 的 `prompt_cache_hit_tokens` 和 `cached_tokens` 也会当作缓存读取来读。完全没有给出缓存计数的 `token_usage` 会带上 `magpie_cache_unknown: true`，这样 magpie 把缓存显示为未知，而不是 0% 未命中（0.2.26）。读和写都是 0 的也一样：Trae 在此按缓存价格计费时（0.2.31）会给出这种回答。
  - 回答之后，插件读取 Trae 的商业会话用量（`/api/v1/commercial/get_session_usage`）。由于 `session_id` 就是会话本身（见上文），那条记录属于该会话，汇集了它所有轮次的计费与缓存读取，所以一轮只报告它自己在这一记录中的份额：现在的记录减去上次为该会话读到的记录。还没有基线的轮次 —— 该会话在这里的第一轮，或者调用方为每个请求各起一个 session —— 当记录只包含这一轮自己的 prompt 和回复时按原样报告；若包含更多，则是整段会话的记录，它只成为后续轮次的基线。记录若没有越过基线，说明它还在被写入 —— 它已经包含更早的轮次 —— 会在等待时间内再读一次；一直没动的记录什么都不报告，既不报 `credit` 也不报 `cached_tokens`，而不是谎报 0，随后下一轮的份额会把两者都补上。读取到记录移动了也不算结算完成，直到它的缓存读取或 credits 也移动了：Trae 会先写一轮的 token，稍后才写缓存读取和费用，夹在两者之间读到的记录会给这一轮一个错误的 `cached_tokens: 0` 并成为基线（plugins#2565，0.2.75）。等待结束时仍写了一半的记录什么都不报告，并保持基线和原来一样；会话的第一轮没有基线，则把它作为基线（0.2.76）。份额的缓存读取不超报告它的这一轮的 prompt。`credits_by_source`（一个字符串，而 `credits_float` 会把很小的费用舍入为 0）作为 `usage.credit`（以及 `usage.credits`）写进响应：magpie 的账本读单数 `credit`，正如 kiro 报告它那样（yetone/magpie#4328）；`token_usage` 没有给出缓存读取时，它的 `extra_info.cache_read_token` 会填充 `cached_tokens`（0.2.58）。流里明确给出的缓存计数优先；被拒绝或失败的查询不改变回答。主机由 `TRAE_USAGE_API_HOST` 指定，否则用区服自己的 —— 只有 Trae CN 有这个主机：Trae Global 的商业主机未知（`api5-normal.trae.ai` 解析不了），所以它的轮次完全读不到结算记录，而不是去问一个永不回应的主机。该读取有自己的超时（1.5 秒），并在等待期间超时后再问一次（0.2.76）。无论流式还是单次响应体，回答的结束最多等待记录 3 秒，因为 Trae 会在轮次结束一秒多之后才结算（0.2.75；流式之前是 400 毫秒）。读取会持续整个等待时间，并保留最后一次用于结果（0.2.76），一旦记录结算立即停止。流的回答和结束先发出再等：只有它的 usage 帧和 `[DONE]` 在等，且等待期间流静默 2 秒后会发一条 SSE `: keepalive` 注释。发到企业自有端点上的企业模型（0.2.53）是租户自己的服务，Trae 不为它记账：用量就用那个端点自己的，也不读结算。同一会话的两个请求同时在途（正文旁边要一个标题、一个子代理）各自从同一个上一次读取处读取记录，所以较早一轮的份额可能被两者都算进去；Trae 自己的总数仍然正确，读取也不串行化，否则一轮会排在另一轮读取后面。`done` 的 `finish_reason` 中 `length`/`max_tokens` 对应 OpenAI 的 `length`。
  - 队列事件被忽略。
  - 写进文本里的 `{"reasoning_content": …}` 对象是推理，Trae 再发一次的推理只发一次。

  插件把这些转换成 OpenAI 流或单个响应体。失败的回复（一个 `error` 事件，或 Trae 的流中断）以错误和 `[DONE]` 结束，没有 finish。

- **工具：**
  - 工具以原生方式放在 `tools` 里，`parameters` 是 JSON 字符串。过去的调用按 Trae 当时生成的轮次回传：一条携带它的助手 `tool_calls` 消息（每个调用为 `{id, type: "function", function_call: {name, arguments}}`），后面跟一条回答它的 `tool` 消息。Trae 对这种历史回复原生调用；如果改为向它要文本形式的调用 —— 用系统提示描述 `<tool_call>` 块、把之前的调用写成这种块 —— 模型就会写这种块，而流把块截断时会变成错误（plugins#38）。Trae 不接受连续两条同角色消息，所以助手轮次的文本会折叠进它后面的调用轮次，连续的调用轮次会合并成一个 `tool_calls` 列表。
  - 对于 Kimi（Moonshot）模型，工具的 schema 会先改写成 Moonshot 的 "moonshot flavored json schema"，Trae 在拒绝它们时会用 4027 "tool call failed" 引用它：没有 `type` 的 `enum` 或 `const` 会补上其值的类型，与 `type` 并列的 `$ref` 以及与 `anyOf` 并列的 `type` 会按 Kimi 接受的形式写（与 kimi-work 相同的规则）。请求自己的工具不会被改动，Kimi 原样接受的 schema 逐字节保持不变。其他模型的工具原样发送。
  - 没有名字的调用会被丢弃，回答它的 `tool` 结果也一并丢弃：Trae 要求有名字，而空的 `tool_calls` 列表配上不指明任何调用的结果不是它能接受的轮次。
  - 没有文本的结果会写成 `(no output)`（只有图片时为 `(the result's image follows)`）：结果的文本为空时 Trae 会以 4027 拒绝整个请求，把它当成调用轮次未被回答（在 Trae CN 上测得，#251）。回答不了历史所发送调用的结果，会作为文本放在 `user` 轮次里发回去。
  - 向 Trae 不指定任何工具的请求（没有发送工具，或 `tool_choice: "none"`，例如摘要）会像以前一样把过去的调用和结果作为文本发送：原生轮次的每次实际运行都会携带工具。
  - GLM 还会写它自己的模板 `<tool_call>name<arg_key>k</arg_key><arg_value>v</arg_value></tool_call>`（字符串保持原样，其他类型按 JSON 读），有时会把整个调用写进原生调用的名字里；两者都按该调用读取。名字里含有 GLM 标签的包装、并且其服务在调用中途停下 —— `{"name":"bash","arguments":{"command</arg_key><arg_value>ls</arg_value>` —— 也会被读取：这些标签是服务自己的交接，所以它们之间的是模型文本（未转义的引号按它本来的引号读，值里的逗号保留，字段的闭合标签在它之前结束值），原生调用原本携带的字段与名字文本补全的字段并存。名字对应的工具不在请求中，或读不出任何字段的，原样发送，和任何未知工具一样。
  - 模型写错时块也会被读取：所有引号都转义（`{\"name\":…}`），字符串里的引号或反斜杠未转义，开头把名字写成属性（`<tool_call name="bash">` 配 `<parameter name="k">v</parameter>`），或者流在 `</tool_call>` 之前结束但 JSON 已完整。仍然读不了或被截断的块绝不会当作回答发送：回复以错误结束（非流式时为 502），网关可以重试（plugins#38）。反引号或代码围栏里的 `<tool_call>` 只是文本。
  - Kimi 和 MiMo 有时会用它们训练过的标签写调用：Qwen 的 `<function=name><parameter=k>v</parameter></function>`（裸写或在 `<tool_call>` 内），或 Anthropic 的 `<function_calls>` 包着一个或多个 `<invoke name="…"><parameter name="k">v</parameter></invoke>`。每处都按调用读取，参数值按 JSON 解析，除非工具的 schema 声明是字符串；被截断的按上文的错误处理。这些标签只对请求声明过的工具读取；对其他工具、或在反引号/代码围栏中，它们仍是文本。
  - 来自任一来源的调用都会变成 OpenAI `tool_calls`。名字与请求的工具仅差大小写或标点（`Read`）的，按请求中的名字（`read`）发送；其他都原样发送，以便 agent 告知该工具不存在。
  - Trae 要求回答调用的消息紧跟在调用后：并行调用的结果要作为连续的 `tool` 消息发出，中间不能插入任何消息，否则后面的结果会丢失回答（11148）。
  - 图片：Trae 的列表会把每个模型标为 `multimodal` true 或 false（Doubao-Seed 系列、Kimi K3 与 K2.6、Qwen 3.7 Plus、MiniMax M3 接受图片；GLM-5 与 DeepSeek V4 不接受）。标为 true 的模型被列出为接受图片，发给它的图片会按 TRAE 自己的 agent 发送方式，作为 OpenAI `image_url` 部分放在消息的 content 中与文本并列（plugins#161）。标为 false 的模型会在原位置收到 "[an image, which this model can't see]"。尚未读取列表的模型会发送图片，除非回退列表说明它不接受。
    工具结果中的图片放在所有结果之后的 `user` 消息里，而不是 `tool` 轮次里：在实际端点上测得，`tool` 轮次中的 `image_url` 部分能到达 Kimi K2.6，但到不了 Doubao-Seed（它对红色图片回答 "Blue"/"Black"），而放在用户轮次两者都能读到。一轮的结果必须连续 —— 中间不能插入任何消息（11148）—— 所以图片要等到最后一个结果之后再发。

模型列表来自账号自己的 `/api/ide/v1/batch_get_detail_param`，一次问出每个 function 的列表，正如 TRAE SOLO CN 的做法（当批量请求没有给出列表，或只给出空列表时，回退到 `/api/ide/v1/get_detail_param`，一次一个 function）。自 2026-12-03 起 Trae Global 的 `get_detail_param` 对每个 function 都回答空列表，所以一次两个接口都没给出任何模型的读取是一次读取失败，而不是账号没有模型（0.2.64，plugins#1928）：最后一次有回答的列表保持不变，并告知 magpie 这次列表没有读到，由它保留自己的列表。各列表会合并：SOLO 与 TRAE agent 列出 `chat_v3` 没有的模型（deepseek-v4.1-flash 是 TRAE agent 的，`solo_agent`），SOLO 的 coder 名册列出其他聊天 function 都没有的模型（`glm-5v-turbo`、`kimi-k2.5`、`minimax-m2.7`、`qwen-3.6-plus`，各自由 `solo_coder` 作答）。Trae IDE 自己的列表也会被询问（0.2.63）：`builder_v3`（它在 SOLO 之外模型选择器里显示的那个）与 `builder`（其默认 agent 的），正如 Trae CN 3.4.24 在 `chat_v3` 和 `solo_agent` 之外还会问它们。此前，只有 IDE 提供的模型（其选择器里的免费模型、Discord 报告里的 Kuka）不会被列出。它们最后询问，所以 SOLO 也列出的模型保留它自己的 function。Trae CN 还会只向 3.4.x IDE 列出某些模型（0.2.67，plugins#2241：`Kuka-T`、`deepseek-v4.1-flash-350K` 至 `-500K`、`glm-5.3_advisor`、`search_agent_dpsk_v4.1_flash`，都在 `solo_agent`），所以个人 Trae CN 账号的批量请求会立即再以 IDE 3.4.30 的身份问一次（只有四个版本头不同）。只有这次回答才有的模型会被添加，并以 IDE 的身份询问，因为以 SOLO 身份问它们会得到 4001；SOLO 列出的每个模型都保留 SOLO 的条目与身份。那次询问失败只会损失它的模型。回退列表中没有名字、且在列表读取前就被询问的模型，会先触发一次列表读取。被排除的是 IDE 的辅助项（`usage` 不是 `chat_completion` 的：summary、fast_apply……）、被关掉的配置以及自定义模型槽位。企业自带模型（`config_source` 2，Trae CN 选择器里的 "Enterprise-builtin"）自 0.2.41 起会列出（#1258），除非管理员关掉其中一个（`status` false）；个人自定义模型（`config_source` 3）不会列出，因为它的 key 只在用户的 IDE 里。与企业模型的聊天会在请求体顶部带上 `config_source` 2、`is_custom_model` true，以及其 `model_detail_list` 条目（取 `__dev` 那个，否则第一个）中的 `model_name` 和 `provider`，正如 Trae CN 3.4.20 自己的 `llm_utils_chat` 请求（0.2.43；0.2.41 曾把它们放在 `user_message_context.model_info`，结果企业席位在每个 function 上都得到 4001 "the param is invalid"；0.2.42 从配置读 `provider`，而 Trae 的列表并不带它，于是没发 `model_name`，得到 4023 "something went wrong"）—— **未在真实企业席位验证**。若某个企业模型的 `config_name` 也被 Trae 预设拥有（Trae CN 把 `kimi-k3.1-pro` 同时列为两者，租户的那个在 `aliyuncs` 上），它会被列为 `<provider>//<config_name>`，正如企业控制台的写法（`aliyuncs//kimi-k3.1-pro`），询问时仍用不带前缀的 `config_name` 并带 `config_source` 2；预设保留不带前缀的 id。0.2.59 之前两者都放在裸 id 下，预设条目胜出，企业模型无法被询问（#1605）。没有任何预设同名的企业模型以 `config_name` 作为 id，也响应 `<provider>//<config_name>`。被拒绝的聊天的错误会指出模型、试过的 function 和主机，说明账号的列表里没有该模型时的情况，并指出某个预设对应的企业同名项。

在 Trae CN 上，账号只被列出其套餐拥有的模型（0.2.61）。Trae 的列表把每个模型都列给每个账号，每个条目的 `display_contact_config` 说明可使用它的套餐（`access.data.identity_list`：Free 0、Pro 1、Pro+ 2、Ultra 3、Trial 4、Lite 5、Express 100），Trae 的 IDE 会把其余置灰；即使发问，Trae 也会以 1005 加 `extra` `{"plan":N}` 回答（一个 Lite 账号问 Kimi-K3.1-Pro，plan 5）。账号的套餐按 trae.cn 自己站点读取的方式读取，来自 credits 页的包（`ide_user_ent_usage`）：每个未隐藏且其 `product_type` 属于某个套餐的包（Express 100、Ultra 6、Pro+ 4、Pro 1、Lite 8、Free 0），最高的优先，其次是最近开始的；没有包就是 Free，额外购买的包（2、3、5、7、9）不算。某个模型的身份把该套餐排除在外时，它就不会出现在该账号的列表里，它的 Max 也一样。当页面读不到，或条目没有说明身份时，什么都不排除；企业席位的套餐不读取，企业模型也从不被排除。被 Trae 以套餐为由拒绝的模型会在该账号列表里排除 6 小时，或等到它的套餐读出来不同为止（#1501 的 glm-5.4）。Trae Global 的计费是另一个页面、它的套餐是另一张表，所以它的列表像以前一样整体提供。**未在每个套餐的真实账号上试过。**

上下文（context）是对一个模型测过能在超过它 `dev` 预算的提示上服务的模型（yetone/magpie#5809 及其后续的全部测量都在 Trae CN 上；模型列在 `WIDENED` 里，Trae Global 的保持 `dev`），用列表的 `context_window_tokens.max` 作为基础条目的值，否则用 `dev`；`dev` 是 Trae 自己的 agent 询问时的预算，而在有该证据的模型上，超过它会被服务而不是拒绝。输出用 `__dev` 模型的 `max_tokens`（企业模型用其自身 detail 的，自 0.2.44 起）。这个 `max_tokens` 会随每次聊天发送，agent 的上限被限制在它以内，agent 没有指定时也发送它，正如 Trae 自己的客户端每个模型都发送其 `max_tokens`：不指定时，企业席位的回答恰好停在 2000 输出 token（0.2.43）。在 0.2.44 即使要求 `max_tokens` 4096 仍然如此，所以自 0.2.45 起企业模型的限制也放进 `enterprise_custom_hyper_params`（`max_tokens`、detail 的 `prompt_max_tokens`、`multimodal`），正是 Trae CN 3.4.22 自己的 agent task 放的位置 —— 从二进制读出，**未在真实企业席位验证**。Trae 以 "stop"（或无原因）结束、且用完了给它的每个 token 的回答 —— 发送的 `max_tokens`，或企业模型的 2000 —— 以 `finish_reason: "length"` 结束，让 agent 知道它被截断了。Trae 的 `completion_tokens` 计入推理，而 `max_tokens` 不限制推理，所以自 0.2.54 起只有在计数恰好等于该上限、或扣除推理后的部分达到上限时，回答才被视为在 `max_tokens` 处被截断（plugins#1503：GLM-5.3 对 `max_tokens` 16 回答的完整 "OK"，55 个 token 里 52 个是推理，却被发出为 `length`）。自 0.2.48 起，被这样截断的回答如果截在工具调用中（其 arguments 不是完整 JSON），不会作为调用发送：回答以 `length` 结束并带上调用之前的文本（plugins#1366，一个在 2000 处被截断的调用被作为 `tool_calls` 发出，agent 就停在那里）。截断回答中完整的调用仍作为调用发出；流只把 arguments 不完整的调用先扣留到答案结束。Trae CN 3.4.22 自己的 llm_utils_chat 请求里没有能解除 2000 的字段，所以自 0.2.49 起，一个写出了文本、没有完整调用、恰好被 Trae 截在 2000 的企业模型回答会被继续追问：同一请求、会话与 function，把目前的文字作为助手的轮次，再加一段简短的追问让它从停下的地方继续，`max_tokens` 用 agent 上限剩余的部分。各回答作为一个回答发出，无论是单次响应体还是流，usage 相加，结束取最后一个回答的。被截断的调用被排除，由下一个回答写出。当遇到完整调用、达到 agent 上限、16 个回答之后，或下一个询问失败时停止追问（此时回答以截断的 `length` 结束）。只有推理的被截断回答，或调用前什么都没写的，不会追问。自 0.2.50 起，之后某个回答被 Trae 截在模型推理或调用中、且自身无文本时也会追问，从早先回答写出的文本继续（推理模型被要求继续时会先重新推理，它的第 2 轮是 7683 个字符的推理，截在 2000 处），最多连续 3 个这样的回答。在下一个询问等待时，若流静默 2 秒就发一条 SSE 注释（`: keepalive`），免得 agent 把停顿当成死流；设 `MAGPIE_TRAE_DEBUG=1` 时每个追问的行会说明它的 `round=` 和 `wait_ms=`。**未在真实企业席位验证**，也不清楚模型从停下处接续的流畅程度。

自 0.2.53 起，如果企业自定义模型的 detail 带有可用的 `custom_config`（provider 为 `custom_openai_compatible`、`status` true、`auth_type` 0、有 `ak`、且 `base_url` 以 `/chat/completions` 结尾），它的聊天就完全不经过 `llm_utils_chat`：直接发往那个 `base_url`，正如 Trae CN 3.4.22 自己的客户端发送的那样（plugins#1366，报告者的抓包：在同一个模型上 `llm_utils_chat` 截在 2000，而它输出 8274 和 12182 个 token 并以 `stop` 结束）。请求携带 `Authorization: Bearer <ak>`、`X-Model-Provider`、`User-Agent: hertz`、detail 的 `model_name` 作为 `model`、agent 的 `max_tokens` 限制在 detail 的以内（没有要求时用 detail 的）、agent 发来的 messages 和 tools，且始终是带 usage 的流；工具调用以 OpenAI 形式返回。如果端点不可达、返回错误状态、不是流也不是 completion，或在写出任何内容之前失败，请求就照旧走 `llm_utils_chat`；其中若是 401 或 403，就让该模型保持走 `llm_utils_chat`，直到它的列表给出另一个 `ak`。其他 `auth_type`，或缺少某个字段，都走 `llm_utils_chat`。**未在真实企业席位验证。** 一个带有 `__max` 模型且 `context_window_tokens.max` 更大的模型会被再次列出为它的 Max：`<id>-max`（"… (Max)"），用那个窗口与 `__max` 模型的 `max_tokens`；两者可以来自不同 function 的列表（chat_v3 可以命名 `__max` 模型，而 SOLO 列表给出窗口）。它通过命名 `__max` 的 function 询问该 `__max` 模型，带 `max_tokens`，并把 `user_message_context.model_info.prompt_max_tokens` 设为窗口减它，正如 Max 模式所做。各列表不必在模型的*名字*上一致：chat_v3 把 deepseek-v4.1-flash 叫 "DeepSeek-V4-Flash 正式版"，正如它曾把 DeepSeek-V4-Flash-Official 这样叫，而 SOLO 的列表叫它 "DeepSeek-V4.1-Flash"（yetone/magpie#681）。Trae 的用量页按服务它的那个列表的名字记账，所以插件取模型多数列表给的名字 —— 也就是 Trae 自己的客户端被服务时的名字 —— 并通过带这个名字的列表询问该模型及其 Max。Trae 在 2026-10-09 重命名了它的官方条目，只留下多数列表一致的名字用来区分命名错误的条目。

推理：这些模型会推理，账号列表的每个条目都说明它接受的级别 —— 它的 `reasoning_effort_config`，带选项（`light`、`high`、`extra_high`）和默认值。请求用与 `reasoning_effort` 相同的名字，所以 agent 选的级别会按 Trae 的拼法发送：插件把每个模型自己的级别作为 `variants` 提供（`light`/`high`/`extra_high` 对应 `low`/`high`/`xhigh`；`medium` 和 `max` 在条目命名它们的地方保留原名）。一个最高级别为 `extra_high` 且未命名 `max` 的模型 —— TRAE CN 的 DeepSeek-V4.1-Flash、GLM-5.3 和 Kimi-K3，Trae app 里的 轻/高/极高 —— 也会提供 `max`，发送为 `extra_high`（与 `xhigh` 一样）：极高就是该模型的 max，所以在 magpie 的路由组里它和拥有 max 的成员一样可以升到 max，设为 max 的组会发给它 `extra_high`。命名了 Trae 自己的 `max` 的条目保留它，`extra_high` 作为 `xhigh`。插件对模型没有命名的级别、或条目没有命名任何级别的模型不发送任何东西 —— Trae 会用它自己的默认值服务。命名了这张映射表拼不出来的级别的条目什么都不提供，而不是发一个 Trae 会拒绝的级别。当请求想要某个列表尚未命名的模型的级别时，会读取列表，并且该读取会记住 5 分钟，无论是否产生了条目：一次失败的列表读取，或一个未命名该模型的列表，每次请求只花一次读取，而不是每次都读。（一次读取在 Trae 的列表端点很慢时最多花两个 20 秒超时，而聊天本身不需要列表也能回答。）进行中的读取是共享而不是跳过的：同时到达的请求 —— 会话第一轮旁边的标题请求、子代理 —— 都搭同一趟读取，并且都看到它命名的内容，所以这样询问的 Max 仍然以它基础模型的名字发送，而不是 agent 自己的 `-max` id。宿主的目录刷新也搭同一趟读取，所以一次刷新与一个请求从不问两次。请求发起的读取会吞掉过期（聊天仍可回答）；目录的刷新会抛出它，所以一个过期的账号仍会被标记 —— 包括刷新只是搭了请求发起的读取的情形，这就是为什么过期随时间记录在读取的记录上，而不是从它抛出。宿主的刷新是严格的，所以它再次读取，而不是提供缓存的过期：重新登录会得到新的询问，而不是被告知账号又过期了。

为模型保留的条目，是询问该模型时所用的那个条目，因此也是请求受限于其级别的那个条目，所以各列表在模型级别上的分歧很重要：例如 `computer_use_subagent` 被 `solo_agent` 和 `solo_agent_lite` 命名为带 `light`/`high`，而 `solo_work_lite` 没有级别。选择条目的三个信号 —— 它的 `__dev` 模型、它不携带另一个模型的名字、它携带各列表一致的名字 —— 先决定；在三个信号都打平的条目中，保留命名了级别的那个，这样 Trae 用级别服务的模型不会因为一个没有级别的同族条目而失去它们。

插件列出的每个模型也在 `capabilities` 里声明它推理（`reasoning: true`，带 `toolcall`、`temperature`、`attachment` 以及输入输出模态），回退列表自己的 capabilities 在它有对应条目处保留：magpie 读取 `capabilities.reasoning` 来判断插件列出的模型，缺少它的模型会被显示为不推理（0.2.4）。

当一个列表都读不到时，插件使用该区服自己的回退列表。已知 Trae CN 的 `chat_v3` 服务 GLM-5.2、GLM-5、Kimi K2.6、Qwen 3.7 Plus、DeepSeek V4 Pro 与 DeepSeek V4 Flash；Trae Global 的服务 GPT-5.4、Gemini 3 Flash、Kimi K2.5、MiniMax M2 和 DeepSeek V3.2。实际列表会替换其中任何一个。

### Trae CN 的 agent task（0.2.83）

从 2026-12-21 起，Trae CN 对某些账号的所有 `llm_utils_chat`（不论模型、设备与 function）都返回 4011，而官方 app 在同一账号上仍能聊天。app 是以 SOLO agent task 的方式聊天：`POST /api/agent/v3/create_agent_task`（计费主机），而且这个 task 对那些账号返回 200（plugins#2204）。所以当 `llm_utils_chat` 以 4011 结束时，同一请求会以账号的 15/64 聊天设备与基础模型（绝不用 Max 的 `-max` id；以自身名字列出且以 `-max` 结尾的模型如 `qwen4-max` 就用那个名字，0.2.84）向 task 问一次。如果它作答，该回答就发回去，并且账号此后一小时的聊天都先走 task，一小时后或 task 一失败就再次询问 `llm_utils_chat`。如果 task 也以 4011、额度/登录码或服务器错误拒绝，4011 按原样发出。如果它拒绝的是请求本身（用它自己的码，如模型不被接受时的 4001），就把这个拒绝按其码作为 502 或 Trae 的状态而非 429 发出，账号的聊天仍先走 task（0.2.85）。

- **task 的 prompt 上限（0.2.114，plugins#3142）：** task 只接受最多 256 KiB 的 `user_input`（实测 262,143 字节可答、262,147 字节拒），超限时返回与账号被拒相同的 403 / 4011；现在这类超长请求不再发给 task，`llm_utils_chat` 返回 4011 时会给出 400 `context_length_exceeded` 提示压缩上下文，而不是让账号休息的 429。

自 2026-12-26 起，task 的网关要求请求同时带 `X-Helios` 与 `X-Medusa` 两个头，缺少任一个就以 `4011 access_rejected [U002]` 拒绝，且发生在检查模型之前（plugins#2998）；0.2.93-credits.7 在 `v3Headers()` 里发送两者（任意值都行，但必须都有）。`llm_utils_chat` 即使带上它们仍被拒；积分路径就是 task。

当请求对 task 来说过大时，task 会以 `4011 access_rejected [U001]` 回答，这是对那一个请求的拒绝而不是对账号的（一个 2.1 MB、328 轮的请求体被整体拒绝，而同一请求体裁到 41 轮则作答并扣了 credits）。在 0.2.93-credits.8 之前，该 4011 被当作席位自身的拒绝，会让这一轮的所有请求都去控制台席位池、不扣 credits。0.2.93-credits.8 只让那一个请求回落到控制台；下一个请求仍先问 task，账号也不被标记为已拒绝。

这个单请求回落会通过控制台本身读取控制台的模型列表（0.2.93-credits.9）：账号缓存的列表是消费网关的，其小写 id 会被控制台以 `4001 param invalid` 拒绝，所以在 credits.9 之前回落时用消费网关的拼写发出并失败。

0.2.97-credits.11 把本 fork 的基线移到上游 0.2.97：0.2.93-credits.10 已包含的 0.2.94–0.2.96 修复，加上 0.2.97 对带 `access_rejected` 的 4011 的处理（plugins#2998）：返回 429 并带 `Retry-After: 1800`，说明 Trae CN 拒绝的不是来自其自家 app 的请求，这不是限流，重新登录或换账号也没用。

0.2.102-credits.12 把基线移到上游 0.2.102（0.2.98–0.2.102：Trae CN 的 v5 通道、v5 图片与提示适配、v5 结算用量、v5 思考/工具重试以及控制台 v5 上的企业自带模型，外加有界的 `$ref` schema 处理）。积分优先保留其开关与用量窗口，且当消费网关以 401 1001 拒绝列表读取时，模型列表读取会回落到席位的控制台。0.2.102-credits.13 让积分优先企业席位也能使用 v5，并把控制台拼写的 `DeepSeek-V4.1-Flash-1214` 映射到 v5 在 `api5-normal` 上期望的消费网关拼写，修复 500 `5900000` 的同时仍扣 Credits。同一个拼写也会在积分优先启用时向 magpie 暴露，使企业席位从控制台获得的列表与个人账号从消费网关获得的列表在路由中匹配。0.2.102-credits.15 反向移植 PR #3054 的 5900000 兜底：积分优先企业席位先请求 v5 的计费主机（消耗 Credits），只有计费主机对所有函数都以 5900000 拒绝时，本轮才回落到控制台 v5（席位池）；该拒绝会记住一小时，避免后续每轮重复尝试全部七个函数。

仍停留在 0.2.82 或更旧版本的主机也会对同一 4011 作答：它需要此版本或更新。magpie 会在请求仍经插件进行时搁置插件的自动更新（最多 12 小时）；插件页上的 Update 是用户主动发起的更新，从不被搁置（plugins#2905）。

task 的请求体像客户端那样封口：使用客户端密钥的 AES-256-GCM，其前 8 字节与随机 salt 异或（以十六进制放在 `X-Request-Pin` 里），请求时间（秒）作为附加数据放在 `X-Requested-At` 里。对话作为一段 prompt 发出，系统的话在最前面，工具作为名为 `client` 的 MCP 服务器；调用以 `run_mcp` 形式回来，并被解包成模型调用的工具。直至 0.2.96，系统的话是作为始终应用的规则（`raw_rules`）发出的，而 Trae 在它过长时会丢弃（70,000 字符能到达，90,000 不行），所以编码 agent 的系统提示从未到达模型（plugins#3011）；0.2.93-credits.10 像 0.2.96 那样把它们放在 prompt 顶部。task 是 Trae 自家的 agent，它的提示也教模型使用 Trae 的内置工具，所以模型可能调用请求方从未声明的工具：一次一次地调用 `Task`，而 DeepSeek Harness 只有 `subagent`（0.2.89）。对未声明名字的调用会被读回为它显然就是的那个已声明工具：名字只差大小写或标点的那个（若它接受完全相同的参数，例如 `read` 的 `Read`），或对 `Task` 则是只知道 prompt 就启动 agent 的那个工具（永远不是 fork，且有两个时都不是），`query` 对应到 `prompt`。Trae 自己的 agent 类型与回复语言会在工具没有对应位置时被去掉。任何其他调用，或缺少工具必需内容的调用，按模型给出的原样发送。

直至 0.2.93，带工具的 prompt 最后还会有一段说明，列出这些工具并告诉模型通过 `run_mcp` 调用。模型会把它当作对话的一部分读进去，并重复在推理里，而且它与自身提示要求直接调用工具的客户端相矛盾：DeepSeek Harness 在 PTC 模式下不断发出 Trae 拒绝的调用，直到该轮以 `consecutive invalid tool call 5 times` 失败（plugins#2956）。0.2.93-credits.10 像 0.2.94 那样不再发送这段说明。已声明的工具用它自己的名字（`full_label`）标记；只有被命名为 Trae 自身循环工具之一（`ToolSearch`、`DeferExecuteTool`、`Agent`、`SendMessage`、`new_context`）的工具才会得到 `client_` 前缀，所以模型会用 prompt 和历史里给出的名字来调用。并且 task 的回答只取客户端自己的轮次（plugins#2965、#2966）：子 agent 的事件（`parent_agent_run_id`）、`ToolSearch` / `DeferExecuteTool` 发现步骤，以及 Trae 云自己运行的工具（`require_local_execution` 为 false）都被排除，写成回答文本的调用会像聊天的那样被读取（plugins#2962）。这套读取移植自 trae2api-hub（MIT，见 THIRD_PARTY_NOTICES.md）。
Trae Global 与企业席位不使用它（积分优先下的 Trae CN 席位在消费网关上聊天，其 4011 会像个人账号那样询问 task；关闭积分优先时不使用 task）。

task 只接受已上传的图片，所以插件会先上传，以同一账号进行（0.2.92，plugins#2836）：计费主机上的 `get_resource_upload_url` 告诉它传到哪，字节用其给出的密钥 PUT 到那里，然后 `commit_resource_upload_result` 确认它已在那里。随后 task 用图片 id 被询问，prompt 在图片原来所在处写 `[Image #N]`。这对用户最新的图片执行，且会在为它们发起的工具调用期间保留，也覆盖模型上次说话之后新增的图片（包括工具结果里的）；更早的图片则作为占位行。id 保留一小时，所以再次发送的图片不会被再次上传。只有内联发送的 PNG、JPEG、WebP 或 GIF 会被上传。以链接给出图片的轮次，或上传失败/超过 30 秒的轮次，照旧留给 `llm_utils_chat`，账号的其他聊天仍先走 task。这些调用来自 MIT 许可的 trae2api-hub，由 @changjun-zheng 在两个账号上试过；**本插件自己的代码未在真实账号上试过**。
一轮中 task 可能用多次模型调用来回答，每次有自己的 `token_usage`，其 prompt 包含本轮已写的内容。该轮的 prompt 及其中读到的缓存取第一次调用的；回复与推理是所有调用合并的（plugins#2860，0.2.88；此前只取最后一次调用的）。task 的流总是说没有从缓存读取。本轮实际读到的和它的 credits 在 Trae 以 task 自己的随机 session id 记的会话用量里，所以插件在答案完成后去那里读，最多等 3 秒（0.2.93，plugins#2904，由 @Xzz13 测得：第二轮有 99% 来自缓存）。多次调用的轮次在那里按所有 prompt 合并记账，所以它的缓存按第一次 prompt 的份额计。设 `MAGPIE_TRAE_DEBUG=1` 会记录每个询问的 task、它如何回答以及回复如何结束。

task 隶属于它的 `conversation_id`，Trae 会结束一个与同一 id 上另一个 task 重叠的 task，且无话可说 —— 一个没有文本的 502，magpie 会重试或换另一个账号。所以插件让同一会话的 agent task 一个接一个执行，不同会话与账号仍并行。一个在等待轮次时被取消的 task 不会卡住队列，且封口请求体在等待之后才构造，所以它的 `X-Requested-At` 是发送时刻，而不是入队时刻。

### 卡死的 conversation_id（0.2.91，回移）

Trae CN 的 4011 可能属于某个 `conversation_id` 而非账号：同一个 id 在所有账号上都被拒绝，而新的 id 在同一账号上能回答（shuishuipingan/trae2api-hub#39，plugins#2836、#2409）。当 4011 结束了 Trae CN 聊天的每个 function、设备以及 agent task 时，插件会在同一账号上用轮换后的 `conversation_id` 把整个聊天再问一次，并在插件进程里记住那个 id，供该聊天后续轮次使用，这样它们不会再回到卡死的那个。第二次 4011 按原样报告：没有第三次询问，且 HTTP 429 永不轮换。对 Trae 而言轮换后的 id 是新会话，所以它的 prompt 缓存前缀和用量行会从头开始。

积分优先的企业席位也会轮换：它的消费网关 `llm_utils_chat` 返回 4011 `access_rejected`，而积分路径是 agent task，所以 task 的 4011 会被轮换并再次询问 task，之后席位才回落到控制台的席位池。实际上只有轮换后的 task 也被拒时（或席位在本轮已被标记为拒绝），才会到达控制台席位池。

企业席位的登录常常不带 uid 或 name（它的控制台登录把两者都留空）。此时会话 id 与按账号隔离的状态所依据的账号取自 token 自己的 id（或 `user_id` / email），否则取席位的设备，这样两个企业席位不会再共用一个 conversation_id —— 或一个轮换后的 id，后者被第二个席位使用时 Trae 会返回 4011。

### Trae CN 的 v5 通道（0.2.98）

自 2026-12-26 04:41 CST 起，Trae CN 对所有报告的账号（plugins#2998）在两个 v3 端点 —— `llm_utils_chat` 与 `create_agent_task` —— 上都返回 4011 `access_rejected [U002]`，而它自己的 app 在同一账号上仍能聊天。3.4.44 的 app 在 `POST /api/agent/v5/generate`（计费主机 `api5-normal.mchost.guru`）上聊天，请求体与 agent task 一样封口：客户端密钥的 AES-256-GCM，其前 8 字节与随机 salt 异或后以十六进制放在 `x-request-pin`，12 字节 nonce，请求时间（`x-requested-at`，秒）作为附加数据，请求体是 `base64(nonce || ciphertext || tag)`。v5 不需要 `X-Helios` / `X-Medusa`；它检查 app 版本头（`3.4.44`，code `20261222`）—— 版本对不上就是 `500 5900000`。

所以现在 `trae-cn` 的聊天首先在 v5 上询问（`v5bridge.mjs`）；对话作为一条 user 消息放进从 3.4.44 app 捕获的 agent-run 信封（`v5template.json`；账号、prompt、时间、模型和工具按请求填入）。`reasoning_effort_level` 接受 `light` / `high` / `extra_high`，分别对应 low/minimal、medium/high 与 max/xhigh；客户端的工具作为名为 `client` 的 MCP 服务器的延迟工具发送，模型通过 `ToolSearch` 加载并经 `DeferExecuteTool` 调用。bridge 自己回答每个 `ToolSearch` 轮次，并用流里的 `context_id` 与 `history_id_list` 继续该轮，并按 task 的方式解包调用（0.2.98）。文本与推理作为它们的 delta 到达时即传给 agent。一个只推理并以无回答文本、无工具调用结束的轮次，会在同一会话上用一条后续 user 消息再问一次，最多三次（0.2.100），而不是作为空回答结束。声明了工具时，prompt 以两步的 `ToolSearch` -> `DeferExecuteTool` 形式结尾：v5 会拒绝没有 `tool_call_delta` 的裸名工具调用（只在下一个历史里返回 `Tool's name X is not available in given tool list`，finish 为 `tool_calls`），它会以无工具调用的停止到达 agent。以那种方式被拒的轮次，或 finish 为 `tool_calls` 却未解析出调用的轮次，会在同一上下文带上该提醒再问一次，最多两次（0.2.100）。v5 按请求所代表的 agent（`solo_agent`、`chat_v3`、`solo_work_lite` 等）路由：被请求的 function 以 `500 5900000` 拒绝的模型，会按下一个列出它的 function（`solo_agent` 优先）询问。对 `v5/generate` 返回 `404` 的主机仍会得到它的 v3 `llm_utils_chat`，并且该轮不再在 v5 上询问。

企业的自带模型（`config_source` 2）在其租户列表里，而 `api5-normal` 没有。它会通过席位控制台的 v5（`console.enterprise.trae.cn`）用其裸 `config_name` 询问，带 `config_source: 2`、`is_custom_model: true` 以及在 agent 上的 `provider`；以预设身份询问时，它在每个 function 上都是 `500 5900000`（#3042，0.2.101）。同一席位上的预设模型照旧询问。拒绝会指出 v5 是在哪个主机上询问的。

请求提供的工具就是它声明的那些，`tool_choice` 指定时只有指定的那个，带 `"none"` 时没有。对未声明名字的 `DeferExecuteTool` 调用会以那个名字原样回到 agent，绝不作为名字相近的工具。v5 不发送 `max_tokens`。

图片会像 agent task 那样上传到 Trae 的存储（上文），每轮一次，消息用 id 引用它们。当某张无法上传时，一张都不发送，并在文本中每个位置说明有一张模型看不到的图片。

一轮若 120 秒没有进展 —— 只有 `progress_notice` 或静默 —— 会以 `400` `V5_STALL` 结束，而不是让请求一直挂着；`MAGPIE_TRAE_V5_STALL_MS` 可覆盖该等待时间。两个隐藏条目 `Doubao_1_6` 与 `doubao-for-auto` 是 `Doubao-Seed-Code` 的别名，按后者询问；七个非聊天模型的隐藏条目（自动路由通道和子代理模型）不再列出。

v5 会在 prompt 超过约 190k 输入 token 时压缩它，并在请求没有服务器端历史时以 `4026` "no consumed history prefix available for compaction" 拒绝 —— 被展平的 v5 轮次从来没有这种历史。bridge 让展平后的 prompt 保持在 180k 输入 token 以下（`MAGPIE_TRAE_V5_INPUT_TOKENS` 可覆盖）：最旧的轮次被丢弃，保留第一条消息与最新的消息，除非第一条自己就占了四分之一的空间；单条消息超过预算时保留其尾部与系统文本。模型会被告知较早的消息或消息的开头被省略。`4026` 回答 `400`，而不是重试的 `502`。

v5 的一轮像 task 的那样带 `token_usage`，其结算记录也按该轮自己的 `user_message_id` 读取：它的 `conversation_id` 每个请求都是新生成的，因此指不到任何记录。缓存读取和 credits 就在那条记录里 —— v5 的 `token_usage` 在 Trae 按缓存价格计费时仍回答 `cache_read_input_tokens` 为 0 —— 所以 v5 一轮报告的命中率与 credits 来自记录，正如 v3 的那样（0.2.99）。

### 两条 Trae CN 通道是插件选项（0.2.112，plugins#2998 / #3140）

自 2026-12-29 起 Trae CN 对 `v5/generate` 也返回 4011 `access_rejected [U002]`，而官方客户端的 `create_agent_task` 仍返回 200。该 task 要求 `available_tool_list` 至少 10 项，空列表会返回 403 / 4011；0.2.112 起 `v3Body` 把工具声明补齐到 16 项（客户端自有工具优先，其余用 `__trae_client_tool_slot_N` 占位），并把每项以 `client_<name>` 放进 `available_tool_list`，声明工具保留自己的 `full_label`，占位工具的调用会被丢弃而不结束本轮。

供应商编辑页的 **Plugin options** 新增两个默认开启的开关：`agent_v3`（新 V3 通道 / create_agent_task）与 `agent_v5`（原 v5 通道 / v5/generate）。关闭 `agent_v5` 会跳过 v5，先问 `llm_utils_chat`，4011 时再按 `agent_v3` 回落 task；关闭 `agent_v3` 则不走 task。聊天路径本身不变。

### 一次询问没能成为回答时

没能成为回答的询问会再次被问，最多三次询问（0.2.74）。这包括 fetch 在到达 Trae 之前抛出（无路由、连接被重置、socket 在下被关闭）、Trae 自己的边缘返回 502/503/504，或回答的流在写出第一个事件之前一直静默超过其头部等待。这三者都不是关于账号或模型的话；三者在 Trae 侧都有来有去。两次询问之间的等待是 400 毫秒和 1200 毫秒，带一点抖动，免得两个 agent 遇到同一失败后在同一个毫秒回来，且 agent 取消该轮会截断这些等待。

重试的询问是同一请求 —— 同一 `session_id`、同一工具、同一些图片 —— 所以 Trae 把各次尝试读作同一个会话。这正是它再次被问而不是从头开始的原因：每个尝试一个新 `session_id` 会让 Trae 的用量详情显示额外行，并让它的限流按账号计数。429 永不再次询问：那是账号自己的限流，再回来正是构建那次长串 4011 的原因，插件会把那段长串报告为长期拒绝而非短暂拒绝。

已经写出第一个事件的询问永不再次询问。从那时起 agent 在读一个回答，第二个副本就是同一个回答两次 —— 也就是 Trae 计费两次的一轮 —— 而半截回复后跟一个完整回复比中断更糟。该点之后的断裂以它的错误与 `[DONE]` 结束流，正如失败的回复一贯如此。

有两个等待约束一个保持打开却没有任何内容的响应体，否则那一轮永远不会结束：`MAGPIE_TRAE_STREAM_HEAD_MS`（300000）用于等待回答开始，`MAGPIE_TRAE_STREAM_IDLE_MS`（120000）用于等待它开始后事件之间的间隔。等待回答开始是两个该长度的等待，一前一后：等待头（在请求本身上，因为没有对响应体的读取能看到永不来的头；截断回复的后续询问也受此约束），然后等待第一个事件。头等待在头进来的那一刻结束 —— 在它之内到达的早期 `token_usage` 会在同一个长度的限制下继续等回答，所以已经开始写出内容的响应体不会被一个本为永不来的头设置的计时器切断。只有什么都还没读到就耗尽的等待才会再次询问：在某个事件之后耗尽的等待 —— 例如单独一个 `token_usage`，第一次读取会越过它 —— 会以 "the answer stopped" 结束该轮，而回答开始后的断裂照旧结束。耗尽的等待会松开连接。设为 0 则两者都关闭，回答像以前那样读到自己的结尾。`MAGPIE_TRAE_ASK_TRIES`（3）限制询问次数；1 关闭重试。设 `MAGPIE_TRAE_DEBUG=1` 时，每个重试询问的行会说明之前那次的结果。

## 续期

Trae CN（自 0.2.3 起）像它的客户端那样续期 JWT，并绑定账号的设备：

- **位置：** `POST api.trae.cn/trae/api/v3/oauth/ExchangeToken`，带 refresh token、设备（`DeviceInfo`：其 id、machine id 和公钥）与 `DeviceProof`。
- **设备密钥：** 每个账号在登录时为它生成的 ECDSA P-256 密钥对（对 0.2.3 之前登录的账号则在第一次续期时生成），与登录一起保存。
- **证明：** 该密钥的 ECDSA-SHA256 签名（base64），签的是 `POST\n/trae/api/v3/oauth/ExchangeToken\n{ClientID}\n{RefreshToken}\n{Timestamp}\n{Nonce}`。
- **以谁的身份：** 先 TRAE SOLO CN（`en1oxy7wnw8j9n`、`SOLO_PC`），再 Trae CN 的 IDE（`ono9krqynydwx5`、`IDE_PC`）。
- **refresh token：** 保留；这次续期不消耗它。

登录页给的 token 会立即以这种方式续期。当 Trae 拒绝绑定设备的续期时，插件按 0.2.3 之前的方式续期。

Trae Global，以及作为回退的 Trae CN，在区服的 auth 主机（`api.trae.cn`、`growsg-normal.trae.ai`）的 `/cloudide/api/v3/trae/oauth/ExchangeToken` 续期。那里 Trae 每次发放新的 refresh token 并消耗旧的，所以同一时间只运行一次续期。

magpie 会在 JWT 结束前十分钟通过 `auth.refresh` 续期（`refreshLead`）。每个请求也会在结束前两分钟检查它（供 OpenCode）。

**refresh token 自己的结束（0.2.68）。** 恰好发生在 JWT 14 天末尾的一次失效，既可能符合更早结束的 refresh token，也同样可能符合被另一个客户端的续期结束了的 refresh token —— 这在 magpie 第一次在 JWT 结束时才续期时才会显现。所以登录的 refresh-token 结束时间现在从回调（`refreshExpireAt`）和续期回答（`RefreshExpireAt`）读取，与登录一起保存（`refreshExpiresAt`），当一个请求发现它比 access token 更早结束时，会提前在那之前续期，尽管 access token 还有几天。提前量是一天（`REFRESH_LEAD_MS`），但绝不超过上次续期给出的生命期的一半，所以生命期不到一天的 refresh token 会在其中点续期，而不是每次请求都续期。该提前量也与登录一起保存（`refreshLead`），这样第二个 magpie 进程或一次重启会在同一点续期，而不是第一次请求时再续一次。一次续期会给出新的一对，它的结束时间就往后移，于是不会有东西立刻再次续期。绑定设备的续期（Trae CN 自己的那种）保留 refresh token，所以它的结束时间不能移动：一旦为该结束续期过，对该 token 就不再视为到期（`refreshEndSettled`，像 `refreshLead` 一样与登录一起保存），否则每个请求都会续期直到它过去。新 token 或一个更晚结束时间的到来会清掉它 —— 包括通过 magpie 自己的续期，因为 `auth.refresh` 总是发送该标志。回答给出的结束时间不在未来时会被读作未知（`0`），与缺失时一样，这样过去的结束时间不会在每个请求上续期。只为 refresh token 结束时间到期、在 JWT 仍有生命时被拒的续期，会用该 JWT 服务请求，且不会再次消耗被拒的 token：重新登录的提示留给 JWT 自己的结束，和以前一样。此版本上线后，报告者保存的 `refreshExpiresAt` 对照 JWT 的 `exp` 就能确定是两者中的哪一个（plugins#2247）。

账号会在这些情况下被标记为需要重新登录：

- refresh token 被拒绝；
- 请求得到 401，或得到一个意味着登录失效的码：两个区服都是 1001，Trae Global 是 20101。

Trae 在账号的 token 被续期时会把其他客户端登出。因此 magpie 续期之后，IDE 可能要求你重新登录。

## 错误

| Trae 的回答 | Agent 得到什么 |
| --- | --- |
| 401 / code 1001（两个区服），20101（Global） | 401，账号被标记需要重新登录 |
| code 4008 / 1005 / 4011（额度、套餐、限流；两个区服） | 429 |
| Trae CN 的 4008，在账号的 credits 页（同一北京日读取）没有任何还有余额的包时（0.2.82，plugins#2765） | 带 Trae 原话的 429，错误里有 `(code 4008)` 和 `resets_at`：下一个北京 00:00，当天的签到可再给 credits。magpie 会让账号休息到那时，而不是每 15 分钟问一次；读到 credits 时会提前再问（一次签到、买了一个包） |
| Trae CN 的 `llm_utils_chat` 4011，而 agent task 用自己码拒绝了同一个请求（0.2.85） | task 的原话和码，作为 502 或 Trae 的状态，说明是问了 agent task，且 `llm_utils_chat` 对账号回 4011 |
| Trae CN 的 4011，在账号 30 分钟内每个请求都如此且中间没有回答，或 30 分钟后第一个请求且此前没问过（0.2.72） | 429 说明多久、这不是短暂限流，以及别人发现了什么（app 能用，重新登录没用；plugins#2409），带 `Retry-After: 1800`；在那之前是 Trae 原话和 `(code 4011)` |
| 从任意 function 来的 code 1005 指名套餐（`extra` `{"plan":2}`） | 403 "the model … is not available to this account's plan"，点名账号套餐、模型所在套餐、最多六个该套餐拥有的模型、码、模型和试过的 function；模型从该账号列表里排除 |
| 其他一切 | Trae 的消息和码，作为 502 或 Trae 自己的状态。没有消息但带 `extra` 的聊天拒绝会改为点名 `extra`（前 300 字符，0.2.77，#2701）：插件不认识的码（Trae CN 企业的 4227）是一个错误，不是把席位挪到网关的理由 |

### 查看发送了什么

在环境变量里带 `MAGPIE_TRAE_DEBUG=1` 启动 magpie，每个聊天请求会向 magpie 的日志（`app.log`，以及 magpie 以 `magpie serve` 运行时的终端或 `docker logs`）写两三行：

- `trae debug: request <id> POST <url> <body>`：插件发给 Trae 的 `llm_utils_chat` 的请求体，含 `max_tokens` 与 `enterprise_custom_hyper_params`。每条消息只写角色与长度，每个工具只写名字；带登录信息的头从不写出。
- `trae debug: request <id> answered <status> <content-type>`。
- `trae debug: reply <id> trae_finish=… usage=… calls=… finish_sent=…`：Trae 给的结束（`""` 是 Trae 的 "stop" 或没有）、它的用量、Trae 给的调用、N 个调用被截断未发时的 `cut_calls=N`，以及发给 agent 的结束。

在自己的端点询问的企业模型（0.2.53）会写 `trae debug: request <id> POST <base_url> direct ak_chars=<n> <body>`：只写 `ak` 的长度，从不写 `ak`。其他请求都发往 Trae，由它的云再问企业模型的网关，所以那个请求体不在 magpie 的日志里。

## 用量

magpie 的用量卡显示账号的套餐与额度，来自该区服计费的那个页面：

**Trae CN** —— credits 页面：

- **来源：** `api.trae.cn/trae/api/v2/pay/ide_user_ent_usage`。
- **加总什么：** 每个权益包的 `credits_limit`（-1 表示无限）以及该包已用多少。
- **显示什么：** 一个 Credits 窗口：各包总量中已用的 credits 及其占比，magpie 像 WorkBuddy 那样显示为已用或剩余。
- **更晚结束的包（自 0.2.91）：** 窗口的重置时间是最早一个仍有余额的包的结束时间，并说明结束得更晚的包里有多少 credits（`outlasts`）。magpie 的「到期前使用」于是只催促最早到期的 credits；在此之前它会把全部 credits 都当作在那个结束时丢失（plugins#2910）。没有指明结束时间的包不计入。
- **免费 credits（自 0.2.70）：** 只要有一个仍有余额的包是白送的，窗口就标 `free`：Trae 没收它的钱（`charge_amount` 为 0，每月的每月登录赠送包和每次签到奖励都是这样），它也不是任何付费套餐自己的包。一个先花免费额度的 magpie 路由组于是先花这个账号，不管它是什么套餐。
- **没有 credits 了（自 0.2.82）：** 列出了包但没有一个还持有未结束的 credits 时，窗口的重置时间是下一个北京 00:00，当天的签到可再给 credits（plugins#2765）。在签到或买了一个包之后的读取会指明更晚的重置时间，于是 magpie 认为窗口重新开始。

**Trae CN 的企业（SaaS）账号** —— Trae 的企业控制台，用人民币计费，而不是消费者页面计数的 credits。控制台的回调把它的 host 写成裸的（`console.enterprise.trae.cn`）；自 0.2.54 起按 https 读取，没有指明可用 host 的企业登录保留它的控制台。在此之前没有 host 的席位（其 token 的 scope 为 `saas`，在顶层，或自 0.2.55 起在 `data` 下）不需重新登录就按其控制台读取（plugins#1516）：

- **来源：** `console.enterprise.trae.cn/trae/gtm/tob/api/v1/config/get_personal_quota` 取额度，`…/get_user_model_usage` 取花费，两者都是空 body 的 POST；`…/get_personal_core_data` 取该周期的 `ResetTime`，以及按量付费额度是真实额度时的 `PayAsYouGoUsed`；credits 行则用上面的消费者 credits 页面。
- **加总什么：** 席位池（`seat_pool_currency_quota`，人民币；控制台的按量付费哨兵值表示无上限），加上各模型自己的 `total_cost_currency` 之和 —— 控制台不给自己算总数。低于该哨兵值的 `paygo_currency_quota` 是第二个额度（core 页面的 `PayAsYouGoTotal` 保持 0，不是上限）；它已花掉的是 `PayAsYouGoUsed`；池子停在哨兵值却有真实 `PayAsYouGoUsed` 时仍是真实花钱（12-29 实测某席位请求烧掉 ¥268.36 按量付费），自 0.2.111 起它单列一行。控制台对空 body 的回答是当前周期的花费，也就是席位池重置所依据的；真实账号的和与它的用量页一致。只计账号自己的席位：管理员的回答带着租户里的每个席位。
- **显示什么：** 一个 Seat Usage 窗口，`¥已用 / ¥总量` 及占比，按控制台说的周期重置；当按量付费额度是真实额度时，再给一个 Pay-as-you-go 窗口（额度及占比）；池子为哨兵值但正在按量付费时只显示花费；然后是被标为 `aside` 的消费者页面额度的 Credits 窗口。花费页面失败时 seat 行显示 `? / ¥总量`，而不是读起来像什么都没花；core 页面没给出的按量付费数字同样显示 `? / ¥总量`。
- **哪些账号：** 登录把 `console.enterprise.trae.cn` 指明为账号 host 的。个人账号，以及用量页面什么都答不出的账号，按以前读取。
- **为什么两个都读：** 消费者页面也对一个企业账号作答，给出一个经实测真实调用不碰的 credits 额度 —— 经 magpie 的两次调用让控制台花费各移动了 ￥0.0002，而 credits 停在 4700 中的 4.4。席位池才是一个请求实际花的，所以 credits 行是 `aside`：magpie 显示它但不据它路由。credits 是否是席位池耗尽后的后备，尚不清楚 —— 没有账号花完过自己的池子。credits 页面或周期页失败时，席位池仍然保留。
- **积分优先（Trae CN provider 上的一个选项）：** 打开后，标准的企业控制台席位把模型请求发往消费者网关（`trae-api-cn.mchost.guru`）—— 与拒绝聊天（4245）的控制台已回落到的同一个 host —— 它花登录自身的 Credits。用量仍读取控制台的 Seat Usage 作展示，但标记为 `aside`，Credits 窗口变成 magpie 据以路由的那个。若 credits 页面没有指明额度，该账号是一个错误，而不是回落到席位池。企业自定义模型 host 不受影响，企业专属模型可能不会在消费者网关上列出。消费者网关回答 4011 时，先问 agent task（与个人账号一样）；若 task 也以 4011 结束，则轮换会话并再问 task 一次，之后席位才在这一轮回落到控制台席位池。在该回落中发送控制台的模型拼写：控制台用另一种大小写列出同一个 config_name（`deepseek-v4.1-flash-1214` → `DeepSeek-V4.1-Flash-1214`，`Doubao-Seed-2.1-Pro` → `Doubao-Seed-2.1-pro`），对消费者网关的拼写回 4001 param invalid，magpie 把它显示为 502。控制台根本不列的消费者模型没有后备。默认关闭：席位继续使用控制台和席位池。
**Trae Global** —— 美元计费的权益：

- **来源：** `POST api-sg-central.trae.ai/trae/api/v1/pay/user_current_entitlement_list`（US 账号问 `api-us-east.trae.ai`）。
- **加总什么：** 包的美元额度（`basic_usage_limit` 加 `bonus_usage_limit`）以及各自用了多少（`basic_usage_amount`、`bonus_usage_amount`）。
- **显示什么：** 一个 Dollar Usage 窗口，额度里已用的美元，按包结束时重置。

**Trae Global 的企业（SaaS）账号** —— 国际部署自己的企业控制台，用美元计费：

- **来源：** `console.enterprise.trae.ai/trae/gtm/tob/api/v1/config/get_personal_quota` 取额度，`…/get_user_model_usage` 取花费，`…/get_personal_core_data` 取周期 —— 都是空 body 的 POST，与 Trae CN 控制台的三个页面相同。
- **加总什么：** 席位池（`seat_pool_currency_quota`；控制台的按量付费哨兵值表示无上限）加各模型自己的 `total_cost_currency` 之和。
- **显示什么：** 一个 Seat Usage 窗口，`$已用 / $总量` 及占比，按控制台说的周期重置；当按量付费额度是真实额度、或哨兵值下正在花钱时再给一个 Pay-as-you-go 窗口，与 Trae CN 一样。国际区服没有消费者 credits 页面，所以没有 credits 行。
- **哪些账号：** 登录把 `console.enterprise.trae.ai` 指明为账号 host 的。其他账号按以前读取。
**未验证。** 没有国际企业账号可用来实测，且 `console.enterprise.trae.ai` 对另一个区服的 token 回「请先登录」—— 与它对完全没有 token 的回答一模一样，所以无法知道它是拒绝了 token 还是想要一个自己的控制台会话。路径与字段是照着国际控制台自己的构建读出来的，它像 Trae CN 的控制台一样命名了 `seat_pool_currency_quota`、各模型的 `total_cost_currency` 和 `ResetTime`；这样的账号的控制台到底会不会作答仍不清楚。上面 Trae CN 的路径才是对真实账号跑过的那个。

正因为不清楚，这个控制台不允许标记登录：它的 401 作为读取的错误报告，账号保持登录，而 Trae CN 的控制台（实测接受 IDE 自己的 token）会标记它。否则，一个想要自己会话的控制台会把每个国际企业账号都标记为过期，而重新登录也清不掉。

带错误码的 200 会显示为 Trae 自己的消息，而不是空回答。

没有错误的读取是用请求发送的 token 进行的，所以它说明登录有效（`signIn: "renewed"`）：magpie 之前从请求的 401 设下的「重新登录」标记会被清掉（0.2.79；在此之前，账号在 magpie 里保持登出状态，而它的用量读取正常）。在 Trae 自己的端点上一个能用的聊天回复也会说 `X-Magpie-Sign-In: renewed`（0.2.80，plugins#2749）；失败的回复，或使用自己 key 的企业模型直连端点，保持该标记不变。失败的读取保持标记不变，企业读取中控制台的其他页面或 credits 页面拒绝了 token 时也一样。

## 每日签到

Trae CN 为每日签到（每日签到）给 credits；Trae Global 没有这样的页面，所以仅限 CN。magpie 可以每天为每个账号按一次（设置里，或用量卡上的开关），通过 `auth.checkin`：声明后状态说今天已签就是 `claimed`，之前就说已签是 `done`，页面被禁用是 `inactive`，声明回答 9095（此设备今天已签到）或 9074（Trae 没有为这个账号的设备接受它），或回答 code 0 而回读仍说今天没签，是 `ineligible`；登录被拒或任何没成功的回答是 `failed`，当天稍后会再试。`ineligible` 是当天的答案：magpie 到明天为止不再问那个账号，只读它的状态。

它通过本插件的 fetch 问 Trae CN 自己的页面，以该账号的身份、按 Trae CN IDE（3.3.104）发送它们的方式发送：它的 Cloud-IDE-JWT（临近结束时先续期）、它的设备（`x-device-id`、`x-device-brand`、`x-device-type`、`x-os-version`、`x-app-version`）以及一个客户端的 User-Agent（TRAE SOLO CN 的 Electron shell）。自 0.2.1 起：Bun 自己的 User-Agent 和聊天的头每次都得到 9074「当前参与用户太多，请稍后再试」（yetone/magpie#808）。自 0.2.3 起 JWT 也绑定到设备（见续期）：在 `/cloudide/…` 续期的 JWT 不带设备，即使带上客户端的头，声明也会被回答 9074。

- **状态：** `POST api.trae.cn/trae/api/v2/ug/checkin_credits/status`，body `{"req_source":1}`（magpie 的 `{}` 会作为它发送）：`enable`、`checked_in`、`credits`。
- **声明：** `POST api.trae.cn/trae/api/v2/ug/checkin_credits/claim`，同上，只在它开着且今天没签时。
- **设备，当这台机器上有 Trae CN 自己的客户端时（0.2.14）：** 这台机器的 Trae CN 桌面客户端登录的账号就在客户端自己的设备上签到，即 Trae 的设备服务注册的那个：`x-device-id` 是客户端 `globalStorage/storage.json` 里键 `iCubeAuthInfo://icube-dc:<id>` 里的 id，`x-device-type` 与 `x-os-version` 是本机的，不发 `x-device-brand`。账号按客户端登录（`iCubeAuthInfo://icube.cloudide`，明文 JSON 或客户端固定编解码，正如 dingminhua/dsh-connect-trae 读的那样）里的 `userId` 匹配。该文件只读：不写入任何东西，也从不使用客户端的 token。在一个账号上客户端的声明通过了，而插件在自己设备上的得到 9074（yetone/magpie#808、#1920）；是否就是这个头改变了它，还没在真实账号上试过。其他每个账号保持自己的设备，无法读取或辨认、或不持有单一设备的文件不改变任何东西。
- **每个 profile 都会被读（0.2.21）：** 一台机器可以有多个 Trae CN 客户端 profile —— IDE 和 TRAE SOLO CN 各写自己的 `storage.json`，各指明该 profile 登录的账号及该账号的设备。所以每个 profile 都会被读，登录为该账号的那个用它的设备作答，这就是两个账号如何各在真实客户端设备上签到的。以前只读第一个 profile 且由它决定所有账号：第二个账号自己的 profile 从未被看到，一个登录为别人的 profile（或一个解析不了的文件）会挡住它之后的每个 profile。没有登录为该账号、或没有指明单一设备的 profile 会被跳过，而不是终止搜索。文件：macOS `~/Library/Application Support/Trae CN/…` 和 `…/TRAE SOLO CN/…`，Windows `%APPDATA%\Trae CN\…`、`…\TRAE SOLO CN\…`（或 `trae-cn`），Linux `~/.config/trae-cn/…`、`…/Trae CN/…`、`…/TRAE SOLO CN/…`。IDE 的文件夹在真实安装里见过（macOS 和 Windows）；TRAE SOLO CN 的名字和它的 `iCubeAuthInfo://` 键按同一区服同一客户端写的方式读取，还没有对着真实文件核对过 —— 如果不同也无害，因为不存在的文件夹、或没被命名的键，根本不会被读取。以自己 `--user-data-dir` 启动的客户端找不到：没有这些目录的列表可读。
- **其他每个账号的设备（0.2.16，自 0.2.30 起 15 位）：** 它自己的设备 id，采用 Trae CN 接受的形态。Trae CN 对插件 19 位 id 上的声明回答 9074，而同一账号和 token 在 16 位 id 上被接受（magpie-community/plugins#194）。2026-11-05 它对 16 位也回答 9074（plugins#709）：同样的 token 和账号、同样的插件头和 body，相隔几秒，账号自己的 16 位 id 得到 9074，而 15 位 id —— 甚至一个什么都没注册过的随机 id —— 被接受：在三个账号上、来自两台机器的两个 ISP，以及用 wild-work 的头也一样。所以自 0.2.30 起每个账号都用由其自己设备 id 和 uid 生成的 15 位 id 签到（已经是 15 位的照用）：每天同一个 id，从不轮换，从不以 0 开头，也不是别的账号的。它的聊天请求与续期保留登录时的设备（自 0.2.71 起 15 位和 64 位十六进制；自 0.2.16 起 16/32；之前 19/32）：没有测量表明那里需要另一个，且设备被绑定进续期的登录。
- **返回什么：** Trae 的回答原样。401 或 code 1001 标记账号需要重新登录。code 9095 表示此设备今天已签到，当天有效。code 9074 表示 Trae 没有为该账号的设备接受声明：它自己的话说是池子忙，但两次测量并不支持 —— 同一账号、token 和头在 16 位 id 上被接受，而 19 位得到 9074（plugins#194）；2026-10-23 同一账号和头在 Trae 从未见过的设备 id 上被接受，而该账号自己的 id 回答 9074。消息会这么说，并且不会把人赶到 Trae CN 的 app，因为问题不在那里。把这台机器上的账号登录到 Trae CN 客户端是唯一见过能改变 9074 的事，但还没在真实账号上试过，所以不在消息里点名；当声明已经搭了客户端的设备时也不点名，因为那只会告诉用户去做他们已经做过的事。账号自己的设备从不轮换：9095 是当天的答案，9074 会在由 uid 生成的唯一那个 id 上再得到下面那一次声明，之后就没有了。除非客户端登录为该账号，否则不会给任何账号别的账号的设备或它自己的客户端设备。
- **没有客户端时的一次 9074 会再声明一次（0.2.29）：** 这台机器上没有 Trae CN 客户端登录为它的账号，在 9074 之后立刻再得到一次声明，用的是检查 Trae CN 账号而无客户端的工具所发的请求：luckymiaow/trae-mate 的（MIT），iJetLi/dsh-providers-hub 也是这样发的。Body `{}`，`x-user-region: CN`，User-Agent `VSCode 1.107.1 (TRAE SOLO CN)`，它的 market、LSCBD 和 session 头，以及仅由 uid 生成的 15 位设备 id（trae-mate 的 `device_map.rs`），不带任何 IDE 的设备头。在 plugins#722 上，本插件声明得到 9074 的那个账号每天通过 providers-hub 签到；在 plugins#709 上，也发 body `{}`、`x-user-region: CN` 和 15 位 id 的 wild-work 每次声明第一次就被接受，所以它 8 秒的重试从未跑过：等待不是改变 9074 的东西。plugins#709 的二分随后发现 id 的长度才是决定性的（16 被拒、15 被接受，头和 body 都不改变什么），自 0.2.30 起第一次声明就走 15 位（上文）。这个请求保留作后备，因为它没有用 16 位 id 测过，且只走一次：第二个 9074 是当天的答案，没有其他码会再声明，搭了该账号自己客户端设备的声明也不会。尚未在真实 Trae CN 账号上试过。
- **用了哪个设备，会说出来（0.2.25）：** 9074 或 9095 的消息末尾会写声明所用的设备：这台机器的 Trae CN 客户端的（登录为该账号的），或 magpie 自己的，以及找到了几个客户端 profile、没有一个登录为该账号。另一个 profile（登录为另一个账号）也持有的客户端设备也会说出来：两个账号在一个设备上签到，而 Trae 每天只接受一次。不点名任何 uid 或设备 id。在 plugins#436 上两个账号共用一台机器，它的两个 profile（`Trae CN`、`TRAE SOLO CN`）都是第一个账号的；它签到了，第二个得到 9074，这要手动跑 `clientDevice` 才解释得清。以自己 `--user-data-dir` 启动的 profile 不会被读，也没理由去读：2026-10-29 TRAE CN 3.4.4（Windows 11）在这样的文件夹里把第二个账号的登录分开保存，却给了它和默认文件夹相同的设备 id，客户端自己也对那个账号说「本设备今日已签到」。签到按设备计数，所以一台机器上只有第一个签到的账号拿到当天的 credits；其他账号的用量、模型和请求不受影响（plugins#436，以不计划关闭）。
- **声明的 code 0 不是答案（0.2.22）：** Trae 对一个什么都没登记上的声明回答 code 0，所以每次声明后都会回读状态，只有今天已签才报告为 `claimed`。自 0.2.22 起没签上的是 `ineligible` —— 当天的答案，而不是当天稍后再试的 `failed`：`failed` 会带着退避在当天剩余时间重试，每次重试都是又一次声明，对 Trae 一直回答 code 0 的账号，这会把一天一次声明变成很多次，而一个滞后于已落地声明的状态会被读成没签一次并再声明一次。当天不会再声明；只读状态，所以赶上来的滞后仍报告为 `done`。声明授予的 credit 是它的 `credits`，或只命名了 `extra_credits` 时的那个；Trae CN 的声明通常两个都不命名（`{"code":0,"message":"success"}`），这时回读的 `credits` 就是那个 credit。两者从不相加：状态在 `credits` 旁边带 `extra_credits`（真实账号上是 100 和 100），而当天给的是 100。

只有 `api.trae.cn` 的 `/trae/api/` 页面会这样发送；任何其他不是聊天请求的 URL 仍被拒绝（400）。需要 0.1.4 或更新版本。