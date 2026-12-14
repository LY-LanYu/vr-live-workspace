# VR Live Workspace

面向普通直播和 VR 直播的 Windows OBS Studio 中控台。普通桌面直播可以用浏览器控制 OBS、使用虚拟摄像头或 RTMP 直推，并把 B 站、抖音和小红书的弹幕放进横竖屏皮肤。VR 主播可以用 SteamVR 和 Desktop+ 的手柄面板操作同一个中控台，在头显的左掌浮窗里查看弹幕。双机直播可以通过 SRT 把 Windows 合成的节目送到 Mac OBS。

VR Live Workspace is a Windows OBS Studio dashboard for desktop and VR live streaming. It supports OBS Virtual Camera, direct RTMP streaming, SRT handoff to Mac OBS, customizable overlays, and aggregated chat from Bilibili, Douyin, and Xiaohongshu (RedNote). SteamVR and Desktop+ add controller access and an in-headset chat overlay.

| 想做的事 | 从这里开始 |
| --- | --- |
| 从零装 OBS、配置虚拟摄像头、直推或局域网接力 | [OBS 与第三方工具接入](docs/INTEGRATION.md) |
| 创建横竖屏皮肤，修改排版、文案和弹幕位置 | [皮肤制作指南](docs/SKINS.md) |
| 理解数据和控制流程，给项目提交修改 | [实现与接口](docs/ARCHITECTURE.md) · [参与贡献](CONTRIBUTING.md) |
| 给 AI 或自动化工具快速查阅 | [项目索引 llms.txt](llms.txt) |

## 从零开始

普通直播的基础组合是 **Windows + OBS Studio + Node.js（含 npm）+ 本项目**。下面的安装脚本会装入中控，并安装默认的弹幕接收器 catbus。使用 [OBS 官方安装版](https://obsproject.com/download) 时，可以直接启动 OBS。本项目需要 Node.js 22.22.2 或更新的 22.x、24.15.0 或更新的 24.x，或 26 及以上版本。[Node.js 下载](https://nodejs.org/download/release/)

在 Windows 上解压 [GitHub 发布包](https://github.com/LY-LanYu/vr-live-workspace/releases)，或者克隆仓库。需要带皮肤的示例时，在源码目录打开 PowerShell，生成一套横竖屏皮肤，再安装中控。

```powershell
node examples/skin/create-skin.mjs .\my-skin '主播 A' '主播 B'
.\Install-OpenWorkspace.ps1 -SkinRoot .\my-skin
.\Install-Catbus.ps1
```

只想在已有 OBS 场景里加弹幕时，可以直接运行 `.\Install-OpenWorkspace.ps1`，随后运行 `.\Install-Catbus.ps1`。安装器可接入已有皮肤，或者在 OBS 里直接添加本页列出的观众弹幕地址。catbus 固定使用 npm 的 `catbus-cli@0.3.0`。打开安装器给出的 `Start-OpenWorkspace.cmd` 以前，先退出占用 7332 端口的旧版中控进程。

编辑 `%LOCALAPPDATA%\VRChatPersonalStreaming\rooms.local.json`，在 `rooms` 填入各自平台的房间号，保留字符串引号。某个平台暂时不用时留空。在实际直播房间中测试。若 catbus 提示需要登录，按其文档在同一个 Windows 用户下完成该平台的登录。房间配置中只填房间号。[catbus](https://github.com/cv-cat/catbus) · [catbus 能力表](https://github.com/cv-cat/catbus/blob/master/docs/capabilities.md)

例如，需要重新登录 B 站时，可以从 PowerShell 调用已安装的 catbus。

```powershell
node "$env:LOCALAPPDATA\VRChatPersonalStreaming\vendor\node_modules\catbus-cli\dist\cli\main.js" bilibili auth login
```

中控台「工具」里的「开始接收弹幕」启动监听，「停止接收弹幕」停止监听并清空画面。状态计数表示实际收到过弹幕的房间数。观众页显示昵称和正文，主播和 VR 页面额外显示平台。

在 OBS 添加观众弹幕浏览器源，或按 [皮肤制作指南](docs/SKINS.md) 加载刚生成的本地皮肤。需要用中控操作 OBS 场景、音量和虚拟摄像头时，再按 [OBS 接入步骤](docs/INTEGRATION.md#从空白-obs-搭起来) 装载 `obs-bridge.lua`。

## 按直播方式装配

| 需求 | 要配合的组件 |
| --- | --- |
| 普通单机直播 | OBS + 本项目 + Node.js + catbus。平台提供推流地址时用 OBS 直推；若使用直播客户端，可选 OBS Virtual Camera，并在客户端单独设置音频输入。 |
| VR 手柄控制和头显弹幕 | 在单机组合之上加 SteamVR 和 Desktop+。将中控网页放进手柄可操作的面板，将主播弹幕放进左掌浮窗。 |
| 把 Warudo 等程序的透明画面送进 OBS | 发送端开启 Spout，Windows OBS 安装 Spout2 插件并添加 Spout2 采集源。 |
| 本机转发或多平台视频输出 | 按平台入口选用 MediaMTX、本机 FFmpeg 转发与直播客户端。各平台的直播权限和密钥由各自后台提供。 |
| Windows 合成、Mac 推流 | Windows OBS 发送 SRT，Mac OBS 用媒体源接收节目后负责输出。 |

具体安装位置、音频接线和推流步骤见 [第三方项目与 OBS 接入指南](docs/INTEGRATION.md)。

| 使用位置 | 本机地址 |
| --- | --- |
| 桌面中控台、SteamVR 手柄操作面板 | `http://127.0.0.1:7332/` |
| OBS 观众弹幕源 | `http://127.0.0.1:7332/chat/audience` |
| OBS 自定义浏览器停靠窗口，主播查看 | `http://127.0.0.1:7332/chat/host` |
| Desktop+ Browser 左掌浮窗 | `http://127.0.0.1:7332/chat/vr` |

现有节目皮肤或 OBS Dock 若引用安装器替换的本地弹幕页，会按原用途跳到对应视图。安装器也会把 Desktop+ 已保存的旧左掌弹幕地址改为新版地址，保留原有摆放和动作设置。先关闭 Desktop+ 可以让这项修改在安装时生效。新配置可直接用表里的地址，在 Desktop+ 里把中控网页设为可交互的面板，把 VR 弹幕页设为左手锚定的浏览器浮窗。通过 OBS 本地录制确认节目画面里只有观众弹幕。

## UniBarrage 接入

也可以单独运行 xifan2333 的 UniBarrage 分支，将它的本机 API 和 WebSocket 分别设在 `8080` 和 `7777`，把 `rooms.local.json` 的 `provider` 改成 `unibarrage`。如果为 UniBarrage 启用了 API 令牌，通过启动中控台的环境提供 `LIVE_UNIBARRAGE_TOKEN`。中控台停止时只调用停止自己启动的房间。请先按上游授权说明确认使用条件。[UniBarrage 源码及文档](https://github.com/xifan2333/UniBarrage) · [上游授权文本](https://raw.githubusercontent.com/xifan2333/UniBarrage/0f9b5eaee203cb9e3cdfc87496beeadd4d95fe52/LICENSE)

## 本地测试与 GitHub 发布准备

`node --test tests/chat.test.mjs tests/skin.test.mjs tests/install.test.mjs` 检查三平台模拟接收、公开与私有消息字段、安装配置和皮肤生成。真实直播间、三平台同时在线、OBS 的 CEF 皮肤和 VR 头显需要目标设备验收。

## 许可证

本项目源码、文档和示例皮肤采用 [GPL-3.0-only](LICENSE)。直播模型、个人皮肤、OBS 用户配置、房间号、登录态、平台地址和推流密钥由使用者在本机提供。catbus 和 UniBarrage 通过独立进程接入，并各自适用上游授权。[第三方项目列表](docs/INTEGRATION.md#第三方开源项目)
