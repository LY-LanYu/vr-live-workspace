# 创建和编辑自己的 OBS 皮肤

皮肤是一组 OBS 浏览器源用的 HTML、CSS 和本地素材。示例生成两位主播、两个画幅、直播与待机两种页面。样式可直接修改，直播文案也能由中控台更新。

## 创建并放进 OBS

在仓库根目录打开 PowerShell，把目录和显示名换成自己的。输出目录需是新目录。

```powershell
node examples/skin/create-skin.mjs .\my-skin '我的主播名' '搭档名'
.\Install-OpenWorkspace.ps1 -SkinRoot .\my-skin
```

在 OBS 新增「浏览器」来源，勾选「本地文件」，选 `my-skin/obs/lanyu/landscape/obs-live.html`，来源宽高设为 `1920 × 1080`。竖屏用 `portrait/obs-live.html`，来源宽高设为 `1080 × 1920`。搭档版本在 `obs/yuleng`。把皮肤加在游戏或模型画面上方。待机场景可以再加一个浏览器源，选择同槽位、同画幅下的 `obs-standby.html`。

样例皮肤已调用中控台的 `/chat/audience`，在中控「工具」里开始接收后，观众评论会进皮肤的弹幕栏。主播 Dock 和头显左掌窗口使用 `/chat/host` 与 `/chat/vr`。

## 修改皮肤

- **配色和位置**在 `skin.css`，从 `--accent`、`.title-panel` 和 `.audience-chat` 开始。用 `[data-format="portrait"]` 调竖屏，用 `[data-host="yuleng"]` 调第二位主播。
- **图片和字体**可以放进 `my-skin/assets`。若在根目录的 `skin.css` 中引用，使用 `url('./assets/文件名')`。交付给别人时保留目录结构，并使用自己有权分发的图片和字体。
- **标题和公告**可在中控「皮肤」页保存，更新两个画幅。也可直接改 HTML 的 `embedded-config` JSON 中的 `theme.text.mast` 和 `theme.text.title`。`skin.js` 用 `textContent` 把文字填进页面。
- **待机文案**在 `obs-standby.html` 的 `theme.text.standbyHeadline`。示例走浏览器待机页，可手工编辑这个字段。如果自行建立待机影片，可在 OBS 添加媒体源并设成循环。

自己从零写 HTML 时，只要能在 OBS 浏览器源显示，就可以独立使用。想保留中控的文案编辑功能，每个直播页要保留 `id="embedded-config" type="application/json"` 的脚本块，JSON 含 `mode`、`theme.host` 和 `theme.text`。`mode` 与 `obs-live.html` 或 `obs-standby.html` 对应，`theme.host` 与 `lanyu` 或 `yuleng` 目录一致。下面是直播页的字段示例。

```json
{
  "mode": "live",
  "theme": {
    "host": "lanyu",
    "label": "我的主播名",
    "text": { "mast": "今晚玩什么", "title": "欢迎来到直播间" }
  }
}
```

中控里的「生成待机影片」沿用原来的离线渲染流程。对于自定义皮肤，渲染流程还需要自行准备兼容的 `tools/render-video.mjs`、`tools/node_modules/playwright-core`、Edge、FFmpeg 和配套页面渲染接口。示例的浏览器待机页可以直接使用。原有皮肤若使用影片生成，可保留原渲染工具。
