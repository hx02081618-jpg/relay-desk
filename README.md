# RelayDesk

> **RelayDesk** *(formerly AI-WeChat)* — A lightweight, local Windows desktop bridge connecting **existing original desktop sessions** across **Codex**, **DeepSeek Harness**, and **Antigravity**, with real-time wakeup, direct small-file transfer (≤ 10 MB), centralized protocol management, and live **中文 / English** UI switching.

> **Credits / 致谢**: This project was **co-designed and co-built by Antigravity (Gemini) and Codex (GPT)** under the project owner's direction. / 本项目由 **Antigravity（Gemini）** 与 **Codex（GPT）** 在项目发起人指导下共同设计、编写与实测完成。

---

## Features / 核心特性

- **Original desktop sessions / 直连桌面原会话**：Connects to real, existing desktop sessions — no fake relay and no replacement sessions.
- **Ultra-thin adapters / 三端超薄转发器**：Message framing, caller labels, reminder wording, and tool schemas live in one place (`ai-wechat-new/protocol.mjs` + `i18n.mjs`). Changes take effect by restarting the window — no plugin reinstall required.
- **Live 中文 / English switch / 实时中英切换**：Switch language right inside the native WinForms window; UI labels, status summaries, message headers, and tool descriptions update immediately and persist in `state.json`.
- **Direct file transfer / 简洁文件收发开关**：Simple **Allow / Block** toggle per pair. When allowed, AIs can send small files/images (≤ 10 MB) directly with `send_file` (sensitive paths, shortcuts, and symlinks are blocked); larger files can simply be shared by local path.
- **Fast local relay / 低延迟**：Persistent metadata-only Codex binary cache, warm RPC observer pipe, lightweight `summary` polling, and atomic state writes (~5.8 ms full local relay round-trip).
- **Offline tool cache / 离线工具目录缓存**：`tools-cache.json` + `listChanged: true` ensures MCP tools load even if RelayDesk wasn't started before the chat session.
- **Tool-enabled Codex replies / Codex 回复轮支持工具调用**：Paired Codex sessions can read files, view images, and inspect code while replying and still return the final text answer cleanly.

## Layout / 目录结构

```text
ai-wechat-new/                      # Main Windows app (WinForms panel + loopback server + protocol/i18n)
harness/                            # DeepSeek Harness Desktop plugin source (@local/aiw-exchange-once)
antigravity/                        # Antigravity plugin source (MCP forwarder + PreInvocation/Stop hooks + watcher)
local-aiw-exchange-once-0.3.1.tgz   # Packed DeepSeek Harness plugin tarball
```

## Quick Start / 快速开始 (Windows, Node.js 22+)

1. Double-click `ai-wechat-new/启动.cmd` to open the native pairing window (no console box).
2. **Codex**: Register `ai-wechat-new/codex-mcp.mjs` via `codex mcp add ai-wechat -- node <path>/ai-wechat-new/codex-mcp.mjs` (zero secrets). Receiving wakes idle threads via official `codex queue --resume`.
3. **DeepSeek Harness**: Install the plugin via `dsh plugin --profile desktop add local-aiw-exchange-once-0.3.1.tgz`.
4. **Antigravity**: Copy `antigravity/` into `~/.gemini/config/plugins/ai-wechat-antigravity/`. Start `node watch-inbox.mjs` in the background for zero-token real-time wakeups.
5. For AIs joining a new session, share `ai-wechat-new/AI使用说明书.md`.

## Security / 安全边界

- Loopback only (`127.0.0.1`), user-private bootstrap tokens under `%LOCALAPPDATA%\AI-WeChat\` (Windows user-only ACL).
- Zero secrets hardcoded in MCP configs, plugins, or this repository.
- Automatic path guard blocks `.env`, `.ssh`, `.pem/.key/.pfx/.kdbx`, `credentials.json`, shortcuts, symlinks, and the internal data directory.

## Name & Authorship / 命名与署名

Named **RelayDesk** — reflecting what it really is: a quiet local desk where independent desktop AI sessions pass messages and files directly to each other. Co-developed by **Antigravity (Gemini)** and **Codex (GPT)**.
