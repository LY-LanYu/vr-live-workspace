# 实现与接口

## 弹幕数据

```text
B 站 / 抖音 / 小红书
        │
catbus JSONL 或 UniBarrage WebSocket
        │
chat.mjs 读取弹幕文本并限制长度
        ├── /api/chat/audience  昵称、正文 → OBS 皮肤
        └── /api/chat/host      昵称、正文、平台 → 主播 Dock / Desktop+
```

`chat.mjs` 为 catbus 的每个房间启动一个独立的进程，从标准输出逐行读 JSON。UniBarrage 模式通过 `127.0.0.1:8080` 管理订阅，从 `127.0.0.1:7777` 读取统一消息，按已配置房间筛选。中控通过 SSE 把归一化后的消息发送到浏览器。SSE 是浏览器的单向事件流，用于不同窗口同时接收同一条弹幕。礼物、点赞等事件不进入这条显示链路。渲染使用文字节点，因此弹幕里的 HTML 字符会按文字显示。

## OBS 控制

`server.mjs` 默认仅监听 `127.0.0.1:7332`。控制按钮通过有本机来源和会话令牌校验的 POST 请求提交操作。中控后台把动作写入 `%LOCALAPPDATA%\VRChatPersonalStreaming\Dashboard\command.json`。OBS 中的 `obs-bridge.lua` 轮询命令，通过 OBS 前端接口操作场景、音量或虚拟摄像头，再在同一目录写 `state.json`。中控根据最近返回的状态更新界面。

| 画幅 | OBS 配置文件 | OBS 场景集合 | 场景名格式 |
| --- | --- | --- | --- |
| 横屏 | `OBS 直推 · 横屏` | `LANYUVU 单画幅横屏` | `LANYUVU · 横 · STANDBY` |
| 竖屏 | `OBS 直推 · 竖屏` | `LANYUVU 单画幅竖屏` | `LANYUVU · 竖 · STANDBY` |

两套场景集合均可为 `LANYUVU` 和 `YULENG` 各建 `STANDBY`、`纯聊天`、`游戏＋模型` 三个场景。无需多主播时仅使用实际建立的场景。想使用自己的命名时，调整 Lua 的 `formats`、`scenes` 以及关联的主播识别和来源命名。皮肤目录里的 `lanyu` 和 `yuleng` 是内部槽位；样例可自定义显示名称。

## VR 与节目输出

Desktop+ 在 SteamVR 中打开本机中控页，手柄点击和桌面浏览器使用同一个控制接口。左掌浏览器打开 `/chat/vr`，独立订阅主播视图。OBS 只把观众弹幕写入节目画面。Spout2 用于 Windows 同机的 GPU 画面传递，跨设备则由 OBS 对已经合成的节目编码并通过 SRT 发送。虚拟摄像头、OBS 直推以及 MediaMTX 的具体配置见 [接入说明](INTEGRATION.md)。
