# VR Live Workspace v0.1.0-rc.1

- 默认通过 catbus 接收 B 站、抖音和小红书弹幕，保留 UniBarrage 接入。
- Windows 中控台保留 OBS 场景、输出和 VR 入口。观众弹幕、主播 Dock 和 Desktop+ 左掌浮窗共用一套接收服务。
- 附 OBS 虚拟摄像头、平台直推、MediaMTX 中转与 Windows 到 Mac 的配置说明，以及两套横竖屏示例皮肤的生成器。
- 源码采用 GPL-3.0-only。可选的第三方软件按其原许可证单独安装。

本地模拟测试覆盖三个平台的弹幕、观众与主播字段隔离、安装器升级和示例皮肤生成。真实账号、OBS 预览与平台开播、Windows 到 Mac 的实机收流，以及实体 VR 设备上的左掌显示待验收。仓库提供 [Windows CI 示例](examples/github-actions/ci.yml)，首个预发布版可手动运行本地测试。
