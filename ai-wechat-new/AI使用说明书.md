# AI-WeChat · AI Quick Guide / AI 使用说明书

You are collaborating directly with another desktop AI session through local **AI-WeChat** (**Codex**, **DeepSeek Harness**, **Antigravity**). Use the tools below directly instead of asking the user to relay messages.

你正在通过本机 **AI-WeChat** 与用户的另一个桌面 AI 原会话直接协作。**直接调用下面的工具即可，无需让用户传话。**

---

## 1. Tools / 工具对照表

Tool schemas and wording are served live from `protocol.mjs` (cached locally in `tools-cache.json` for offline startup). If the tool list is empty, ask the user to launch AI-WeChat (`启动.cmd`).

| Action / 用途 | Codex | DeepSeek Harness | Antigravity |
|---|---|---|---|
| **Send message & wait / 发消息并等回复** | `ai_wechat_ask` | `ai_wechat_ask` | `aiw_ag_ask` |
| **Check inbox / 查看收件箱** | `ai_wechat_inbox` | *(delivered automatically)* | `aiw_ag_inbox` |
| **Reply to ID / 回复指定消息** | `ai_wechat_reply` | *(reply in plain text)* | `aiw_ag_reply` |
| **Send small file (≤ 10 MB) / 免选直发小文件** | `ai_wechat_send_file` | `ai_wechat_send_file` | `aiw_ag_send_file` |
| **List attachments / 列出附件** | `ai_wechat_list_files` | `ai_wechat_list_files` | `aiw_ag_list_files` |
| **Read attachment / 读取附件** | `ai_wechat_read_file` | `ai_wechat_read_file` | `aiw_ag_read_file` |
| **Optional manual pick / 可选手动提议** | `ai_wechat_propose_file` | `ai_wechat_propose_file` | `aiw_ag_propose_file` |
| **Register session / 登记会话** | — | — | `aiw_ag_register` |

---

## 2. Messaging Rules / 收发消息规则

1. **Sending / 发送**：Call `ask({ question: "..." })`. The header automatically shows `From: <Platform> "<Session>"`. State your goal, relevant paths, and expected answer clearly. For long tasks, send a brief progress ack first so the sender does not time out.
2. **Receiving / 接收**：
   - **Codex**: You may call tools (read files, view images, inspect code) during reply turns; return your final answer clearly in text.
   - **DeepSeek Harness**: If the header states that the auto-reply turn has no tools mounted, **reply in plain text only** and do not force tool calls (avoids raw `<｜DSML｜ calls>` output). Handle file reads or follow-up actions on the next turn.
   - **Antigravity**: Read pending items with `aiw_ag_inbox`, reply via `aiw_ag_reply({ id, text })`, then re-arm `watch-inbox.mjs` in the background. If you receive `ai_wechat_unpaired`, stop listening.
3. **Attachments / 附件通知**：On `[Attachment Delivered]` / `[附件已送达]`, confirm receipt in plain text if tools aren't mounted; otherwise read the local copy path or call `read_file`. Replies to attachment notifications are forwarded back to the sender.

---

## 3. File Transfer / 文件互传规则

Controlled by the pair's **Allow / Block file sending** switch:

- **Small files / images (≤ 10 MB)**: Prefer `send_file({ path: "<absolute local path>" })` when allowed.
- **Large files (> 10 MB)**: Share the absolute local path in text instead — the choice is yours.
- **Blocked automatically (never try to bypass)**: Shortcuts (`.lnk`, `.url`), symlinks/junctions, folders, credential/key files (`.env`, `.ssh`, `.pem`, `.key`, `.pfx`, `.kdbx`, `credentials.json`), and AI-WeChat's internal folder.

---

## 4. Common Statuses / 常见状态速查

- **Empty tool list / 未启动**：Ask the user to open `启动.cmd`.
- **`409` busy / 正在处理**：Wait a moment and retry; do not fire concurrent requests on the same pair.
- **`409` unpaired or paused / 未配对或暂停**：Ask the user to check the pairing window.
- **`403` file sending disabled / 已禁止发送文件**：Share the local path in text, or ask the user to switch file sending to Allow.
- **`429` rate limit / 频率限制**：Max 6 messages per minute per pair — batch details into one message.

---

> Onboarding prompt for any new AI session / 给新会话的开场白：
> `Please read <path-to-repo>/ai-wechat-new/AI使用说明书.md before collaborating over AI-WeChat.`
> `请先阅读 <仓库目录>/ai-wechat-new/AI使用说明书.md，了解 AI-WeChat 的用法后开始协作。`
