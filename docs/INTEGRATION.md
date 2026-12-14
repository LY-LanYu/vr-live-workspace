# OBS 与第三方工具接入

由 Windows 上的 OBS 合成场景、采集声音和显示弹幕。根据平台入口，OBS 可以添加虚拟摄像设备、直接推流，或把节目送给另一台 Mac 的 OBS。SteamVR 和开播客户端按需要独立安装。

## 第三方开源项目

| 项目 | 在本项目里的用途 | 来源 |
| --- | --- | --- |
| Node.js | 运行中控服务和弹幕接收适配器 | [项目与许可](https://github.com/nodejs/node) |
| catbus | 默认弹幕提供方。将 B 站、抖音、小红书的直播消息输出为 JSONL | [项目与 MIT 许可](https://github.com/cv-cat/catbus) |
| UniBarrage 的 xifan2333 分支 | 可选弹幕提供方。通过本机 WebSocket 订阅三个平台 | [项目](https://github.com/xifan2333/UniBarrage) · [上游授权](https://raw.githubusercontent.com/xifan2333/UniBarrage/0f9b5eaee203cb9e3cdfc87496beeadd4d95fe52/LICENSE) |
| OBS Studio | 场景合成、浏览器源、Lua 控制、虚拟摄像头、直播编码和录制 | [项目与许可](https://github.com/obsproject/obs-studio) |
| OBS Spout2 插件 | Windows 上接收 Warudo 或其他支持 Spout 的画面 | [插件与授权](https://github.com/Off-World-Live/obs-spout2-plugin) |
| Desktop+ | 在 SteamVR 里摆放中控网页和左掌弹幕窗口 | [项目与许可](https://github.com/elvissteinjr/DesktopPlus) |
| MediaMTX | 可选的本机 RTMP 接收与转发 | [项目与许可](https://github.com/bluenviron/mediamtx) |
| FFmpeg | 可选的 B 站本机转发、旧皮肤待机影片渲染；发行版本的许可取决于构建选项 | [FFmpeg 授权说明](https://ffmpeg.org/legal.html) |
| Playwright | 旧皮肤待机影片渲染时驱动浏览器，常规弹幕与 OBS 推流无需它 | [项目与许可](https://github.com/microsoft/playwright) |
| BlackHole | 可选的 macOS 应用间音频回路，给只接收虚拟摄像头画面的客户端提供声音 | [项目与许可](https://github.com/ExistentialAudio/BlackHole) |

## 从空白 OBS 搭起来

1. 从 [OBS 官方页面](https://obsproject.com/download) 安装 OBS。用中控的「启动 OBS」按钮时，Windows 便携版的程序应位于 `%LOCALAPPDATA%\VRChatPersonalStreaming\OBS\bin\64bit\obs64.exe`。使用标准安装版时可以直接打开 OBS，再单独运行中控台。
2. OBS 中新建横屏或竖屏场景。测试用横屏可设 `1920×1080`，竖屏可设 `1080×1920`。加摄像头、游戏画面或 Spout2 来源，再绑定麦克风、桌面音频和模型。需要弹幕上屏时选 Windows 中控的 `http://127.0.0.1:7332/chat/audience` 作为浏览器源。使用 [示例皮肤](SKINS.md) 时，由皮肤里的弹幕栏负责嵌入这个地址。
3. 需要用中控控制 OBS 时，把 [`obs-bridge.lua`](../直播中控台/obs-bridge.lua) 放到 `%LOCALAPPDATA%\VRChatPersonalStreaming\Dashboard`，然后到 OBS「工具 → 脚本」添加它。两套画幅的配置文件和场景集合要按 [控制接口](ARCHITECTURE.md#obs-控制) 中的名字创建，或根据自己已有的场景修改 Lua 映射。
4. 先录制十几秒，回放确认画面方向、游戏声、人声和观众弹幕。主播 Dock 使用 `/chat/host`，Desktop+ 左掌浏览器使用 `/chat/vr`，这两个页面专用于本机查看。

## 方式一：OBS 虚拟摄像头 → 平台客户端

1. 在 OBS 虚拟摄像头设置里选「节目输出」，切到要播的场景，再点击「启动虚拟摄像头」。用现有竖屏工作台时，也可从中控「推流」页启动。
2. 在与该实例 OBS 同一台电脑上的平台客户端，把摄像头来源选为 `OBS Virtual Camera`。横竖屏按客户端预览设置。如果 OBS 才启动虚拟摄像头，重开客户端的设备列表再选择。[OBS 虚拟摄像头指南](https://obsproject.com/kb/virtual-camera-guide) · [安装和授权排查](https://obsproject.com/kb/virtual-camera-troubleshooting)
3. 虚拟摄像头传递节目画面。声音在客户端单独选输入。如果要包含 OBS 的整套混音，可以把 OBS「设置 → 音频 → 监听设备」选为虚拟音频回路，在「高级音频属性」给需要发送的声音源设「监听并输出」，然后在平台客户端把这个回路选为麦克风。Mac 可选 BlackHole。回路没有回采到 OBS 时才开始验收，平台端保留一路混音，检查是否有回声或双音。
4. 对目标平台开一段本地预览确认画面和电平。正式开播动作在平台客户端执行。

## 方式二：OBS 直接推流 → 一个平台

1. 在平台的主播后台取得本场推流地址和推流密钥。OBS「设置 → 推流」选对应服务或「自定义」，按平台给出的字段填写。测试可先用 `30 FPS`、H.264、AAC 和音轨 1，码率和关键帧间隔以平台要求为准。
2. 从 OBS 点「开始推流」，在平台后台核对收流画面、音频和房间状态。平台要求再点一次开播时，在后台操作。OBS 的录制和虚拟摄像头控制在各自的按钮里。每个平台的开播权限、推流地址和密钥都单独处理。[OBS 快速开始指南](https://obsproject.com/kb/quick-start-guide)

## 方式三：OBS → 中控的 MediaMTX → 平台或直播伴侣

- 将 `mediamtx.exe` 放在 `%LOCALAPPDATA%\VRChatPersonalStreaming\MediaMTX`，将 `ffmpeg.exe` 放在 `%LOCALAPPDATA%\VRChatPersonalStreaming\diagnostics\ffmpeg-9.1-essentials_build\bin`。从中控启动本地转发。这个配置把 RTMP 和管理接口限制在本机，分别使用 `19435` 与 `19436`。[MediaMTX 推拉流文档](https://mediamtx.org/docs/features/publish-and-read)
- OBS 中选自定义推流，把服务器设为 `rtmp://127.0.0.1:19435/live`，密钥栏填写本地路径名 `shared`。先跑本机来流，再在中控填入本场需要的接收端。现有中控支持 B 站直播姬的本地接收地址和小红书的转发目标，具体凭据由平台给出。「准备本场转发」保存临时参数，确认后点「启用正式转发」才接通下游。接收端可能随收流自动开播。
- 抖音等采用客户端摄像头的入口可同时走「方式一」。同一个平台房间选定一种供稿方式，两个下游都从同一个已经选定的横屏或竖屏节目取画面。

## 方式四：Windows OBS → 局域网 SRT → Mac OBS → 平台

1. Mac 增加一个「媒体源」，取消「本地文件」，输入格式填写 `mpegts`。输入地址使用 `srt://0.0.0.0:10080?mode=listener&transtype=live&latency=250000&timeout=5000000`，末尾加 `&passphrase=` 及本场局域网口令。
2. Windows OBS 单独建一份自定义推流配置，发送地址使用 `srt://MAC_IP:10080?mode=caller&transtype=live&latency=250000&pbkeylen=16`，将 `MAC_IP` 替换为 Mac 的局域网 IPv4，末尾加同一个 `&passphrase=` 参数。OBS 的「推流密钥」留空；这里的口令只用于局域网连接。
3. Mac 先显示接收场景并录制一段，Windows 再开始发送。两端画布选择相同方向。Windows 的游戏、人声和弹幕由节目一起送来，Mac 用接收源的声音播放或推流。Mac 再按平台入口选择「方式一」或「方式二」。[OBS SRT 接入指南](https://obsproject.com/kb/srt-protocol-streaming-guide)
