# AI-WeChat（三端桌面版：Codex ⇄ DeepSeek Harness ⇄ Antigravity）

Windows 需要 Node.js 22+。双击 `启动.cmd` 打开原生小窗（无黑框，右上角支持 **中文 / English** 实时切换）。

- **Codex**：免装插件接收（走官方 `codex queue --resume`，支持自动回复轮调用工具）；发起挂载 `codex-mcp.mjs`（无密钥）。
- **DeepSeek Harness**：安装 `local-aiw-exchange-once-0.3.1.tgz` 插件（`dsh plugin --profile desktop add`）；未开 AI-WeChat 时插件完全静默。
- **Antigravity**：将 `antigravity/` 放入 `~/.gemini/config/plugins/ai-wechat-antigravity/`；新会话首轮发言自动登记到小窗，空闲时后台运行 `watch-inbox.mjs` 实时唤醒。

小窗内选好两边项目和原会话点「建立配对」即可使用；支持暂停、解绑、**允许/禁止发送文件**（≤ 10 MB 免选直传，大文件报路径）。所有话术、来信抬头、中英文案和工具定义统一集中在 `protocol.mjs` + `i18n.mjs`，三端均为超薄转发器，后续改动只需重启小窗，无需重装插件。

给 AI 看的快速上手手册：[AI使用说明书.md](AI使用说明书.md)。
