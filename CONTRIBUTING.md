# 参与贡献

欢迎贡献平台兼容修复、中控和 VR 交互、皮肤模板及文档。改动可以通过 Pull Request 提交。请说明遇到的问题、预期行为和实际测试过的 Windows、OBS、SteamVR 或 Desktop+ 版本。

本地检查使用 Node.js 22.22.2 或 24.15.0 及以上的 24.x。

```powershell
node --test tests/chat.test.mjs tests/skin.test.mjs tests/install.test.mjs
```

有仓库工作流写入权限的维护者可以将 [Windows CI 示例](examples/github-actions/ci.yml) 放到 `.github/workflows/ci.yml`，让 GitHub 在 Windows 上自动运行同一组测试。

提交的内容应能按本仓库的 GPL-3.0-only 分发。可复现样例使用虚构房间和合成弹幕。第三方模型、皮肤、音乐和图片请先核对授权。排查时保留事件类型、错误码和软件版本即可，本地房间配置、登录态和推流密钥由使用者保管。
