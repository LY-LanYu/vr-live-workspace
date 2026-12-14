const $ = id => document.getElementById(id);
const sceneNames = new Map();
for (const [host, name] of [['lanyu', 'LANYUVU'], ['yuleng', 'YULENG']]) {
  for (const [id, label] of [['standby', 'STANDBY'], ['chat', '纯聊天'], ['game', '游戏＋模型']]) {
    sceneNames.set(host + '-' + id, name + ' · 横 · ' + label);
  }
}
const audioRows = new Map();
const endDialog = $('end-stream-dialog');
const relayDialog = $('enable-relay-dialog');
const views = new Set(['live', 'relay', 'skin', 'tools']);
let token;
let busy = false;
let ending = false;
let obs;
let skinHostLoaded;
let skinRequest = 0;
let statusRequest;
let resourceSnapshot;

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function statusBadge(id, label, active, alert = false) {
  const node = $(id);
  node.textContent = label;
  node.classList.toggle('on', active);
  node.classList.toggle('alert', alert);
}

function updateEndControls() {
  $('confirm-end-stream').disabled = ending || !obs;
  $('cancel-end-stream').disabled = ending;
}

function renderResources(resources) {
  const snapshot = JSON.stringify(resources);
  if (snapshot === resourceSnapshot) return;
  resourceSnapshot = snapshot;
  const container = $('resource-readings');
  container.replaceChildren();
  if (!resources) {
    container.textContent = '资源状态暂不可用';
    return;
  }
  const measured = value => Number.isFinite(value);
  const percent = value => measured(value) ? value + '%' : '—';
  const gigabytes = bytes => (bytes / 1024 ** 3).toFixed(1);
  const memory = (used, total) => measured(used) && total > 0
    ? gigabytes(used) + ' / ' + gigabytes(total) + ' GiB' : '—';

  function reading(label, text, ratio) {
    const item = document.createElement('div');
    item.className = 'resource-item';
    const line = document.createElement('div');
    line.className = 'resource-label';
    const title = document.createElement('span');
    title.textContent = label;
    const value = document.createElement('strong');
    value.textContent = text;
    line.append(title, value);
    item.append(line);
    if (measured(ratio)) {
      const meter = document.createElement('meter');
      meter.max = 100;
      meter.value = Math.max(0, Math.min(100, ratio));
      meter.setAttribute('aria-label', label);
      item.append(meter);
    }
    container.append(item);
  }

  reading('CPU', percent(resources.cpuPercent), resources.cpuPercent);
  reading('内存', memory(resources.memoryUsed, resources.memoryTotal),
    100 * resources.memoryUsed / resources.memoryTotal);
  for (const gpu of resources.graphics ?? []) {
    reading('GPU', percent(gpu.busy), gpu.busy);
    reading('显存', measured(gpu.usedMiB) ? memory(gpu.usedMiB * 1024 ** 2, gpu.totalMiB * 1024 ** 2) : '—',
      measured(gpu.usedMiB) && gpu.totalMiB > 0 ? 100 * gpu.usedMiB / gpu.totalMiB : null);
    reading('编码器', percent(gpu.encoder), gpu.encoder);
    const adapter = document.createElement('p');
    adapter.className = 'muted resource-adapter';
    adapter.textContent = gpu.name + (measured(gpu.temperature) ? ' · ' + gpu.temperature + ' °C' : '');
    container.append(adapter);
  }
  if (!resources.graphics?.length) reading('GPU', '暂无读数');
}

function renderAudio(sources) {
  const activeCount = sources.filter(source => source.active).length;
  const otherCount = sources.length - activeCount;
  $('audio-empty').hidden = activeCount > 0;
  $('audio-empty').textContent = obs ? '当前场景没有活动音源。' : '连接 OBS 后显示音源。';
  $('other-audio').hidden = otherCount === 0;
  $('other-audio-label').textContent = '其他已载入的音源（' + otherCount + '）';
  const keys = new Set(sources.map(source => source.name));
  for (const [name, row] of audioRows) {
    if (!keys.has(name)) {
      row.element.remove();
      audioRows.delete(name);
    }
  }
  for (const source of sources) {
    if (!audioRows.has(source.name)) {
      const element = document.createElement('div');
      element.className = 'audio-row';
      element.innerHTML = '<div class="audio-heading"><strong></strong><small></small></div>' +
        '<div class="audio-controls"><button type="button"></button><button type="button">−</button>' +
        '<input type="range" min="-60" max="0" step="0.5"><button type="button">+</button><output></output></div>';
      const [mute, down, slider, up, output] = element.querySelector('.audio-controls').children;
      const row = { element, mute, slider, output, editing: false, muted: false, db: source.db };
      const name = source.name;
      element.querySelector('strong').textContent = name;
      slider.setAttribute('aria-label', name + ' 音量');
      mute.addEventListener('click', () => act('mute', name, { value: !row.muted }, mute));
      down.setAttribute('aria-label', name + ' 音量降低 1 分贝');
      up.setAttribute('aria-label', name + ' 音量提高 1 分贝');
      down.addEventListener('click', () => act('volume', name, { value: Math.max(-60, row.db - 1) }, down));
      up.addEventListener('click', () => act('volume', name, { value: Math.min(0, row.db + 1) }, up));
      slider.addEventListener('input', () => {
        row.editing = true;
        output.textContent = slider.value + ' dB';
      });
      slider.addEventListener('change', async () => {
        await act('volume', name, { value: Number(slider.value) }, slider);
        row.editing = false;
        await refresh();
      });
      audioRows.set(name, row);
    }
    const row = audioRows.get(source.name);
    row.muted = source.muted;
    row.db = source.db;
    row.mute.textContent = source.muted ? '解除静音' : '静音';
    row.mute.setAttribute('aria-pressed', String(source.muted));
    row.mute.setAttribute('aria-label', row.mute.textContent + ' ' + source.name);
    row.element.querySelector('small').textContent = source.active ? '活动' : '已载入';
    const list = $(source.active ? 'audio-list' : 'other-audio-list');
    if (row.element.parentElement !== list) list.append(row.element);
    if (!row.editing) {
      row.slider.value = source.db;
      row.output.textContent = source.db + ' dB';
    }
  }
}

function refresh() {
  if (!statusRequest) statusRequest = pollStatus().finally(() => { statusRequest = undefined; });
  return statusRequest;
}

function renderDouyinCamera() {
  const active = !!obs?.virtualCamera;
  const button = $('douyin-camera');
  button.disabled = !obs || busy || (!active && obs.format !== 'portrait');
  button.textContent = active ? '停止 OBS 虚拟摄像头' : '启动竖屏虚拟摄像头';
  $('douyin-camera-status').textContent = active
    ? '本机画面输出中 · ' + obs.cameraWidth + ' × ' + obs.cameraHeight
    : !obs ? '等待 OBS 连接' : obs.format === 'portrait' ? '本机画面未输出' : '请先在「现场」切到竖屏';
}

async function pollStatus() {
  try {
    const result = await request('/api/status');
    token = result.token;
    obs = result.obs;
    renderDouyinCamera();
    renderResources(result.resources);
    updateEndControls();
    statusBadge('obs-status', obs?.streaming ? 'OBS 推流中' : obs ? 'OBS 已连接' : 'OBS 未连接', !!obs, !!obs?.streaming);
    const receiving = result.chat?.rooms.filter(room => room.status === 'receiving').length ?? 0;
    const roomCount = result.chat?.rooms.length ?? 0;
    const chatIssue = result.chat?.rooms.some(room => ['error', 'login-required'].includes(room.status));
    const chatLabel = chatIssue ? '弹幕连接需检查登录或配置' :
      result.chat?.active ? `弹幕已收到消息 ${receiving}/${roomCount}` : '弹幕未启动';
    statusBadge('chat-status', chatLabel, receiving > 0);
    const relay = result.relay;
    statusBadge('relay-status', relay?.receiving ? '正在接收单路音视频' :
      relay?.online ? '已就绪 · 等待 OBS' : '转发器离线', !!relay?.online);
    $('relay-targets').textContent = relay?.targets
      ? '已启用 ' + relay.targets + ' 路平台转发'
      : relay?.prepared ? '本场资料已准备 · 平台转发未启用' : '本地模式 · 平台转发未启用';
    $('relay-shortcut').textContent = relay?.receiving ? '查看转发状态 →' :
      relay?.targets ? '平台转发已启用 →' : relay?.prepared ? '推流资料待启用 →' : '查看推流状态 →';
    $('start-relay').disabled = busy || !!relay?.online;
    $('prepare-relay').disabled = busy || !relay?.online || !obs || obs.streaming || !!relay?.receiving || !!relay?.targets;
    $('clear-relay').disabled = busy || (!relay?.targets && !relay?.prepared);
    $('enable-relay').disabled = busy || !relay?.prepared || !!relay?.targets || !!relay?.receiving || !obs || obs.streaming;
    const labels = { prepared: '资料已准备', idle: '已启用，等待 OBS', connecting: '连接中', forwarding: '正在转发', error: '连接失败，等待重试' };
    const outputs = relay?.outputs?.length ? relay.outputs : [{ platform: 'B 站直播姬' }, { platform: '小红书' }];
    $('relay-outputs').replaceChildren(...outputs.map(output => {
      const item = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = output.platform;
      const badge = document.createElement('span');
      badge.className = 'status';
      badge.classList.toggle('on', output.state === 'forwarding');
      badge.classList.toggle('alert', output.state === 'error');
      badge.textContent = labels[output.state] || '未配置';
      item.append(title, badge);
      return item;
    }));
    const formatLabel = obs?.format === 'landscape' ? '横屏 · 1920 × 1080' :
      obs?.format === 'portrait' ? '竖屏 · 1080 × 1920' : '画幅未就绪';
    statusBadge('format-status', formatLabel, !!obs?.format);
    const activeSpout = obs?.spout?.filter(source => source.enabled) || [];
    statusBadge('spout-status', activeSpout.length ? activeSpout.map(source => source.name).join(' / ') + ' 已启用' :
      obs?.spout ? 'Spout 已暂停' : 'Spout 状态未知', activeSpout.length > 0);
    for (const control of document.querySelectorAll('[data-format]')) {
      control.disabled = !obs || busy || obs.streaming || obs.recording || obs.virtualCamera;
      control.setAttribute('aria-pressed', String(control.dataset.format === obs?.format));
    }
    $('current-scene').textContent = obs?.scene || '启动 OBS 后可在这里切换场景';
    for (const control of document.querySelectorAll('[data-scene]')) {
      control.disabled = !obs || busy;
      const name = sceneNames.get(control.dataset.scene);
      control.setAttribute('aria-pressed', String((obs?.format === 'portrait' ? name.replace(' · 横 · ', ' · 竖 · ') : name) === obs?.scene));
    }
    document.querySelector('[data-action=refreshSkin]').disabled = !obs;
    renderAudio(obs?.audio || []);
  } catch {
    obs = null;
    renderDouyinCamera();
    token = undefined;
    renderResources(null);
    renderAudio([]);
    updateEndControls();
    for (const control of document.querySelectorAll('[data-format]')) control.disabled = true;
    for (const control of document.querySelectorAll('[data-scene]')) control.disabled = true;
    document.querySelector('[data-action=refreshSkin]').disabled = true;
    statusBadge('format-status', '画幅未就绪', false);
    statusBadge('relay-status', '转发状态未知', false);
    statusBadge('spout-status', 'Spout 状态未知', false);
    statusBadge('chat-status', '弹幕状态未知', false);
    $('relay-shortcut').textContent = '查看推流状态 →';
    $('prepare-relay').disabled = true;
    $('clear-relay').disabled = true;
    $('enable-relay').disabled = true;
    $('relay-outputs').replaceChildren();
    statusBadge('obs-status', '中控服务离线', false, true);
  }
}

function showView() {
  const requested = location.hash.slice(1);
  const view = views.has(requested) ? requested : 'live';
  for (const page of document.querySelectorAll('[data-page]')) page.hidden = page.dataset.page !== view;
  for (const link of document.querySelectorAll('[data-view]')) {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (view === 'skin' && skinHostLoaded !== $('skin-host').value) readSkin();
  window.scrollTo(0, 0);
}

async function act(action, target, extra = {}, control) {
  if (busy || !token) return;
  busy = true;
  if (control) control.disabled = true;
  $('feedback').textContent = action === 'saveStandby' ? '正在生成横竖屏待机影片…' : '处理中…';
  try {
    const { result } = await request('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Dashboard-Token': token },
      body: JSON.stringify({ action, target, ...extra })
    });
    $('feedback').textContent = action === 'launch' && target === 'all' ? 'MediaMTX 已就绪，已发送 OBS 启动请求。' :
      action === 'startChat' ? '已启动弹幕接收，等待房间消息。' :
      action === 'stopChat' ? '已停止接收弹幕。' :
      action === 'startRelay' ? 'MediaMTX 已就绪。' :
      action === 'prepareRelay' ? '本场转发目标已准备。' :
      action === 'enableRelay' ? '正式转发已启用，等待 OBS 输入。' :
      action === 'clearRelay' ? '本场转发目标已清除。' :
      action === 'format' ? '已切换单画幅直推配置。' :
      action === 'launch' && target === 'hostchat' ? '已打开独立的主播私有弹幕窗口。' :
      action === 'launch' && target === 'desktopplus' ? '已启动或复用 Desktop+。' :
      action === 'launch' || action === 'editor' ? '已发送打开请求。' :
      action === 'saveSkin' ? (result.refreshed ? '横竖皮肤已保存并刷新。' : '横竖皮肤已保存，OBS 尚未刷新。') :
      action === 'saveStandby' ? (result.refreshed ? '待机影片已生成并切换。' : '待机影片已保存，下次进入待机场景时载入。') :
      action === 'setVirtualCamera' ? (result.virtualCamera ? '本机虚拟摄像头已开启。' : '本机虚拟摄像头已关闭。') :
      action === 'endOutput' ? '已确认 OBS 输出停止。' :
      '已应用到 OBS。';
    return true;
  } catch (error) {
    $('feedback').textContent = error.message;
    return false;
  } finally {
    busy = false;
    if (control) control.disabled = false;
    await refresh();
  }
}

async function readSkin() {
  const sequence = ++skinRequest;
  const host = $('skin-host').value;
  skinHostLoaded = null;
  $('save-skin').disabled = true;
  $('save-standby').disabled = true;
  $('skin-note').textContent = '正在读取文案…';
  try {
    const data = await request('/api/skin?host=' + host);
    if (sequence !== skinRequest) return;
    $('topic').value = data.topic;
    $('notice').value = data.notice;
    $('standby-headline').value = data.standbyHeadline;
    $('skin-note').textContent = data.mixed ? '两种画幅的文案原来不同。这里显示横屏版本，保存时会同步到竖屏。' : '';
    skinHostLoaded = host;
    $('save-skin').disabled = false;
    $('save-standby').disabled = false;
  } catch (error) {
    if (sequence === skinRequest) $('skin-note').textContent = error.message;
  }
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { launch, action, scene, format, chat } = button.dataset;
  if (chat) act(chat, '', {}, button);
  if (launch) act('launch', launch, {}, button);
  if (scene) act('scene', scene, {}, button);
  if (format) act('format', format, {}, button);
  if (action) act(action, $('skin-host').value, {}, button);
});
$('skin-host').addEventListener('change', readSkin);
$('start-relay').addEventListener('click', event => act('startRelay', '', {}, event.currentTarget));
$('douyin-camera').addEventListener('click', event => act('setVirtualCamera', '', { value: !obs?.virtualCamera }, event.currentTarget));
$('clear-relay').addEventListener('click', event => act('clearRelay', '', {}, event.currentTarget));
$('enable-relay').addEventListener('click', () => {
  if (busy || !token) return;
  relayDialog.returnValue = '';
  relayDialog.showModal();
});
relayDialog.addEventListener('close', () => {
  if (relayDialog.returnValue === 'enable') act('enableRelay', '', { confirmed: true }, $('enable-relay'));
});
$('relay-form').addEventListener('submit', event => {
  event.preventDefault();
  if (busy || !token) return;
  const value = {
    bilibili: { server: $('relay-b-server').value, key: $('relay-b-key').value },
    xiaohongshu: { server: $('relay-x-server').value, key: $('relay-x-key').value }
  };
  $('relay-b-key').value = '';
  $('relay-x-key').value = '';
  act('prepareRelay', '', { value }, $('prepare-relay'));
});
$('skin-form').addEventListener('submit', event => {
  event.preventDefault();
  if (skinHostLoaded !== $('skin-host').value) return;
  act('saveSkin', skinHostLoaded, {
    topic: $('topic').value, notice: $('notice').value
  }, $('save-skin'));
});
$('standby-form').addEventListener('submit', event => {
  event.preventDefault();
  if (skinHostLoaded !== $('skin-host').value) return;
  act('saveStandby', skinHostLoaded, { standbyHeadline: $('standby-headline').value }, $('save-standby'));
});
$('open-end-stream').addEventListener('click', () => {
  $('end-stream-status').textContent = obs ? '' : 'OBS 当前未连接。';
  updateEndControls();
  endDialog.showModal();
});
$('cancel-end-stream').addEventListener('click', () => endDialog.close());
endDialog.addEventListener('cancel', event => { if (ending) event.preventDefault(); });
$('confirm-end-stream').addEventListener('click', async () => {
  if (busy || ending || !obs) return;
  ending = true;
  updateEndControls();
  $('end-stream-status').textContent = '正在检查 OBS 输出状态…';
  const ok = await act('endOutput', '', { confirmed: true });
  ending = false;
  updateEndControls();
  if (ok) endDialog.close();
  else $('end-stream-status').textContent = $('feedback').textContent;
});
refresh();
window.addEventListener('hashchange', showView);
showView();
setInterval(refresh, 2200);
