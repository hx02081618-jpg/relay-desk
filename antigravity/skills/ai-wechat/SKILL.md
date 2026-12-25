---
name: ai-wechat
description: Connect this Antigravity conversation to AI-WeChat so it can communicate bidirectionally with paired Codex and DeepSeek Harness desktop sessions.
---

# AI-WeChat (Antigravity Adapter)

1. Call `aiw_ag_register` to register this exact conversation with the local AI-WeChat window (fetches title and project via `ConversationService/GetConversation`).
2. In the AI-WeChat window, pick **Antigravity**, select this conversation, and pair it with a Codex or DeepSeek Harness session.
3. Before going idle, start `node watch-inbox.mjs` in the background (zero model calls and zero tokens while waiting).
4. On wake, read pending items with `aiw_ag_inbox`, reply using `aiw_ag_reply`, then re-arm `watch-inbox.mjs`. If you receive `ai_wechat_unpaired`, stop listening.
5. Use `aiw_ag_ask` to message the paired peer, and `aiw_ag_send_file` for small files/images (up to 10 MB) when file sending is enabled (or simply share the local path for larger files).
