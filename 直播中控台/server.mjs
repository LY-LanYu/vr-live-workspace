import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { access, readFile, rename, writeFile, mkdir, rm } from 'node:fs/promises';
import { cpus, freemem, networkInterfaces, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createChat } from './chat.mjs';

const address = '127.0.0.1';
const port = Number(process.env.LIVE_WORKSPACE_PORT || 7332);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid dashboard port.');
const origin = 'http://' + address + ':' + port;
const directory = fileURLToPath(new URL('.', import.meta.url));
const deployment = join(process.env.LOCALAPPDATA, 'VRChatPersonalStreaming');
const bridge = join(deployment, 'Dashboard');
const standbyMedia = join(bridge, 'standby-media');
const skin = process.env.LIVE_WORKSPACE_SKINS || join(deployment, 'skins', 'default');
const chat = createChat(deployment);
const launcher = join(directory, '..', 'Start-VRChatStreaming.ps1');
const relayDirectory = join(deployment, 'MediaMTX');
const relayExecutable = join(relayDirectory, 'mediamtx.exe');
const relayApi = 'http://127.0.0.1:19436';
const relayPath = 'live/shared';
const ffmpeg = join(deployment, 'diagnostics', 'ffmpeg-9.1-essentials_build', 'bin', 'ffmpeg.exe');
let bilibiliDestination = '';
let bilibiliForwarder;
let bilibiliStatus = 'idle';
let bilibiliRetryAt = 0;
let bilibiliChecking = false;
let preparedRelay;
const powershell = join(process.env.WINDIR, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const nvidiaSmi = join(process.env.WINDIR, 'System32', 'nvidia-smi.exe');
const token = randomUUID();
const vrLaunchErrors = new Map([
  ['hostchat', '主播私有弹幕窗口未打开，请检查本机弹幕页面。'],
  ['desktopplus', 'Desktop+ 未启动。请先连接头显并启动 SteamVR，再检查 Desktop+ 是否已安装。']
]);
const launcherTargets = new Set(['all', 'obs', 'bilibili', 'xiaohongshu', 'douyin', ...vrLaunchErrors.keys()]);
const hosts = new Set(['lanyu', 'yuleng']);
const formats = new Set(['landscape', 'portrait']);
const scenes = new Set(['standby', 'chat', 'game'].flatMap(scene => [...hosts].map(host => host + '-' + scene)));
const skinPattern = /(<script id="embedded-config" type="application\/json">)([\s\S]*?)(<\/script>)/;
let changing = false;
let renderingStandby = false;
const runFile = promisify(execFile);
let lastCpu = cpuTimes();
let computer = null;
let graphics = null;
let sampledAt = 0;
let graphicsPending = false;

await mkdir(bridge, { recursive: true });

function cpuTimes() {
  let total = 0;
  let idle = 0;
  for (const { times } of cpus()) {
    total += times.user + times.nice + times.sys + times.idle + times.irq;
    idle += times.idle;
  }
  return { total, idle };
}

function resources() {
  const now = Date.now();
  if (now - sampledAt >= 3000) {
    const cpu = cpuTimes();
    const delta = cpu.total - lastCpu.total;
    const cpuPercent = delta > 0 ? Math.round(100 * Math.max(0, Math.min(1, 1 - (cpu.idle - lastCpu.idle) / delta))) : null;
    lastCpu = cpu;
    const memoryTotal = totalmem();
    computer = { cpuPercent, memoryUsed: memoryTotal - freemem(), memoryTotal };
    sampledAt = now;

    if (!graphicsPending) {
      graphicsPending = true;
      execFile(nvidiaSmi, [
        '--query-gpu=name,utilization.gpu,utilization.encoder,memory.used,memory.total,temperature.gpu',
        '--format=csv,noheader,nounits'
      ], { timeout: 2500, windowsHide: true, maxBuffer: 8192 }, (error, stdout) => {
        graphicsPending = false;
        if (error) {
          graphics = null;
          return;
        }
        graphics = stdout.trim().split(/\r?\n/).filter(Boolean).map(line => {
          const [name, ...fields] = line.split(',').map(value => value.trim());
          const [busy, encoder, usedMiB, totalMiB, temperature] = fields.map(value =>
            /^\d+$/.test(value) ? Number(value) : null);
          return { name, busy, encoder, usedMiB, totalMiB, temperature };
        });
      });
    }
  }
  return { ...computer, graphics };
}

async function state() {
  try {
    const snapshot = JSON.parse(await readFile(join(bridge, 'state.json'), 'utf8'));
    if (!Number.isFinite(snapshot.time) || Math.abs(Math.floor(Date.now() / 1000) - snapshot.time) > 3) return null;
    return snapshot;
  } catch {
    return null;
  }
}

async function relayState() {
  try {
    const options = { signal: AbortSignal.timeout(550) };
    const response = await fetch(relayApi + '/v3/config/paths/get/' + relayPath, options);
    if (!response.ok) return { online: false };
    const config = await response.json();
    if (config.name !== 'live/shared' || config.source !== 'publisher') return { online: false };
    const path = await fetch(relayApi + '/v3/paths/get/' + relayPath, options);
    const status = path.ok ? await path.json() : null;
    const forward = config.forward || [];
    const active = status?.ready === true && forward.length ? await fetch(
      relayApi + '/v3/paths/forward-dests/list?path=' + encodeURIComponent(relayPath), options
    ) : null;
    const destinations = active?.ok ? (await active.json()).items || [] : [];
    const outputs = forward.map(({ dest }, index) => {
      const info = destinations.find(item => item.pos === index);
      return { platform: new URL(dest).hostname.endsWith('.xhscdn.com') ? '小红书' : 'RTMP',
        state: info?.state || 'idle' };
    });
    if (bilibiliDestination) outputs.unshift({ platform: 'B 站直播姬', state: bilibiliStatus });
    const targets = outputs.length;
    if (!targets && preparedRelay) {
      outputs.push({ platform: 'B 站直播姬', state: 'prepared' });
      if (preparedRelay.rednote.length) outputs.push({ platform: '小红书', state: 'prepared' });
    }
    return { online: true, receiving: status?.ready === true, targets, prepared: !!preparedRelay, outputs };
  } catch {
    return { online: false };
  }
}

function relayDestination(platform, { server, key } = {}) {
  if (typeof server !== 'string' || typeof key !== 'string' ||
      !key.trim() || /[\s#]/.test(key.trim())) {
    throw new Error(platform + ' 的服务器地址或推流码不完整。');
  }
  let url;
  try { url = new URL(server.trim()); } catch { throw new Error(platform + ' 的服务器地址无效。'); }
  if (!['rtmp:', 'rtmps:'].includes(url.protocol) || url.username || url.password || url.hash || url.search) {
    throw new Error(platform + ' 的服务器地址须为独立的 RTMP 或 RTMPS 地址。');
  }
  const localHosts = ['127.0.0.1', ...Object.values(networkInterfaces()).flat()
    .filter(item => item.family === 'IPv4').map(item => item.address)];
  const matches = platform === 'B 站直播姬' ? localHosts.includes(url.hostname) :
    url.hostname.endsWith('.xhscdn.com');
  if (!matches || url.port === '19435' || url.port === '19436') {
    throw new Error(platform + ' 的服务器与当前接入方式不符。');
  }
  url.hash = key.trim();
  return { dest: url.href };
}

async function monitorBilibili() {
  if (!bilibiliDestination || bilibiliChecking) return;
  bilibiliChecking = true;
  try {
    const relay = await relayState();
    if (!bilibiliDestination) return;
    if (!relay.receiving) {
      bilibiliForwarder?.kill();
      bilibiliStatus = 'idle';
      return;
    }
    if (bilibiliForwarder || Date.now() < bilibiliRetryAt) return;
    const child = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-nostats',
      '-progress', 'pipe:1', '-i', 'rtmp://127.0.0.1:19435/' + relayPath,
      '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', '-f', 'flv',
      '-flvflags', 'no_duration_filesize', bilibiliDestination],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    bilibiliForwarder = child;
    bilibiliStatus = 'connecting';
    child.stdout.setEncoding('utf8').on('data', chunk => {
      if (bilibiliForwarder === child && /out_time_us=[1-9]/.test(chunk)) bilibiliStatus = 'forwarding';
    });
    const finished = () => {
      if (bilibiliForwarder !== child) return;
      bilibiliForwarder = undefined;
      bilibiliRetryAt = Date.now() + 1500;
      if (bilibiliStatus !== 'idle') bilibiliStatus = 'error';
    };
    child.once('error', finished);
    child.once('close', finished);
  } finally {
    bilibiliChecking = false;
  }
}

setInterval(monitorBilibili, 700).unref();

async function setRelayDestinations(forward) {
  const response = await fetch(relayApi + '/v3/config/paths/patch/' + relayPath, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ forward }), signal: AbortSignal.timeout(1600)
  }).catch(() => null);
  if (!response?.ok) throw new Error('MediaMTX 未能更新本场转发目标。');
  await response.body?.cancel();
}

async function prepareRelay(value) {
  const [obs, relay] = await Promise.all([state(), relayState()]);
  if (!obs || obs.streaming || !relay.online || relay.receiving || relay.targets) {
    throw new Error('请保持 OBS 和 MediaMTX 空闲，并先清除已启用的转发目标。');
  }
  const local = new URL(relayDestination('B 站直播姬', value?.bilibili).dest);
  const rednote = value?.xiaohongshu ? [relayDestination('小红书', value.xiaohongshu)] : [];
  const key = decodeURIComponent(local.hash.slice(1));
  local.hash = '';
  await access(ffmpeg).catch(() => { throw new Error('缺少 B 站本地转发所需的 FFmpeg。'); });
  preparedRelay = { bilibili: local.href.replace(/\/$/, '') + '/' + key, rednote };
  return relayState();
}

async function enableRelay() {
  const [obs, relay] = await Promise.all([state(), relayState()]);
  if (!preparedRelay || !obs || obs.streaming || !relay.online || relay.receiving || relay.targets) {
    throw new Error('请先准备本场转发，并保持 OBS 和 MediaMTX 空闲。');
  }
  await setRelayDestinations(preparedRelay.rednote);
  bilibiliDestination = preparedRelay.bilibili;
  bilibiliRetryAt = 0;
  bilibiliStatus = 'idle';
  return relayState();
}

async function clearRelay() {
  preparedRelay = undefined;
  bilibiliDestination = '';
  bilibiliStatus = 'idle';
  bilibiliForwarder?.kill();
  if ((await relayState()).online) await setRelayDestinations([]);
}

async function startRelay() {
  if ((await relayState()).online) return;
  const config = join(directory, 'mediamtx-local.yml');
  try {
    await Promise.all([access(relayExecutable), access(config)]);
  } catch {
    throw new Error('找不到本机 MediaMTX 或它的配置文件。');
  }
  const child = spawn(relayExecutable, [config], {
    cwd: relayDirectory, windowsHide: true, detached: true, stdio: 'ignore'
  });
  let failed = false;
  child.once('error', () => { failed = true; });
  child.once('exit', () => { failed = true; });
  child.unref();
  for (let attempt = 0; attempt < 20 && !failed; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 150));
    if ((await relayState()).online) return;
  }
  throw new Error('MediaMTX 未就绪，请检查本机转发配置和端口。');
}

async function command(action, target, value) {
  if (!(await state())) throw new Error('OBS 控制未连接，请先启动 OBS。');
  const id = randomUUID();
  const file = join(bridge, 'command.json');
  const temp = file + '.tmp';
  await writeFile(temp, JSON.stringify({ id, action, target, value, time: Math.floor(Date.now() / 1000) }));
  await rename(temp, file);
  for (let attempt = 0; attempt < (action === 'format' ? 70 : 18); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 150));
    const snapshot = await state();
    if (snapshot?.ack === id) {
      if (snapshot.error) throw new Error(snapshot.error);
      if (action === 'setVirtualCamera' && snapshot.virtualCamera !== value) continue;
      return snapshot;
    }
  }
  throw new Error('OBS 尚未确认操作，请查看当前画面。');
}

async function endOutput(confirmed) {
  if (confirmed !== true) throw new Error('请确认结束 OBS 直推。');
  let snapshot = await command('endOutput', '');
  for (let attempt = 0; attempt < 24; attempt++) {
    if (snapshot && !snapshot.streaming && !snapshot.virtualCamera) {
      if ((await relayState()).online) await clearRelay();
      return snapshot;
    }
    await new Promise(resolve => setTimeout(resolve, 250));
    snapshot = await state();
  }
  throw new Error('尚未确认 OBS 输出已关闭。请检查 OBS 后重试。');
}

function launch(target) {
  return new Promise((resolve, reject) => {
    const child = spawn(powershell, ['-NoLogo', '-NoProfile', '-File', launcher, '-Application', target],
      { windowsHide: true, stdio: 'ignore' });
    child.once('error', reject);
    if (vrLaunchErrors.has(target)) {
      child.once('exit', code => {
        if (code === 0) resolve();
        else reject(new Error(vrLaunchErrors.get(target)));
      });
    } else {
      child.once('spawn', resolve);
      child.unref();
    }
  });
}

function skinEditorUrl(host) {
  // Let Windows handle the original local editor file via its file association.
  // The host is chosen in the editor, while the dashboard text controls are host-specific.
  return launch('editor');
}

const standbyCopy = 'if(node!==topicBox && node!==noticeBox) node.textContent=theme.text[node.dataset.copy];';
const standbyOverride = `const standbyHeadline = boot.theme?.text?.standbyHeadline;
      if (standbyHeadline && node.matches('[data-scene=standby] .giant-brand')) {
        node.classList.add('dashboard-standby-headline');
        node.textContent = standbyHeadline;
      } else ${standbyCopy}`;
const standbyStyle = '<style id="dashboard-standby-style">'
  + '#stage .giant-brand.dashboard-standby-headline{font-size:152px;line-height:1.16;letter-spacing:-.035em}'
  + '#stage[data-format=portrait] .giant-brand.dashboard-standby-headline{font-size:110px}'
  + '</style>';

async function loadSkin(host, mode = 'live') {
  if (!hosts.has(host)) throw new Error('请选择主播。');
  return Promise.all(['landscape', 'portrait'].map(async aspect => {
    const path = join(skin, 'obs', host, aspect, 'obs-' + mode + '.html');
    const html = await readFile(path, 'utf8');
    const match = html.match(skinPattern);
    if (!match) throw new Error('皮肤导出格式无法识别。');
    const boot = JSON.parse(match[2]);
    if (boot.mode !== mode || boot.theme?.host !== host || !boot.theme?.text) {
      throw new Error('皮肤主播或模式不匹配。');
    }
    return { path, html, match, boot, aspect };
  }));
}

function serializeSkin(item) {
  const config = JSON.stringify(item.boot).replaceAll('<', '\\u003c');
  let html = item.html.slice(0, item.match.index) + item.match[1] + config + item.match[3] +
    item.html.slice(item.match.index + item.match[0].length);
  if (item.boot.mode === 'standby' && !html.includes('dashboard-standby-style')) {
    if (!html.includes(standbyCopy) || !html.includes('</head>')) throw new Error('无法识别待机大字的皮肤格式。');
    html = html.replace(standbyCopy, standbyOverride).replace('</head>', standbyStyle + '</head>');
  }
  return html;
}

async function commitFiles(files) {
  for (const item of files) item.temp = item.path + '.dashboard-tmp';
  const replaced = [];
  try {
    for (const item of files) await writeFile(item.temp, item.next);
    for (const item of files) {
      await rename(item.temp, item.path);
      replaced.push(item);
    }
  } catch (error) {
    for (const item of replaced) {
      if (item.html === undefined) await rm(item.path, { force: true });
      else await writeFile(item.path, item.html);
    }
    throw error;
  } finally {
    await Promise.all(files.map(item => rm(item.temp, { force: true }).catch(() => {})));
  }
}

async function saveSkin(host, topic, notice) {
  if (![topic, notice].every(v => typeof v === 'string' && v.length <= 1200)) {
    throw new Error('标题和公告每项最多 1200 字。');
  }
  const files = await loadSkin(host);
  for (const item of files) {
    item.boot.theme.text.mast = topic;
    item.boot.theme.text.title = notice;
    item.next = serializeSkin(item);
  }
  await commitFiles(files);
  if (!(await state())) return { saved: true, refreshed: false };
  try {
    await command('refreshSkin', host);
    return { saved: true, refreshed: true };
  } catch {
    return { saved: true, refreshed: false };
  }
}

async function verifyOfflineRendering() {
  const snapshot = await state();
  if (snapshot?.streaming || snapshot?.recording || snapshot?.virtualCamera) {
    throw new Error('请在 OBS 停止输出后生成待机影片。');
  }
}

async function saveStandby(host, headline) {
  if (typeof headline !== 'string' || headline.length > 48 || /[\r\n]/.test(headline)) {
    throw new Error('待机滚动提示限一行，最多 48 字。');
  }
  if (renderingStandby) throw new Error('正在生成另一组待机影片。');
  renderingStandby = true;
  const pending = [];
  const videos = {};
  let committed = false;
  try {
    await verifyOfflineRendering();
    const files = await loadSkin(host, 'standby');
    await mkdir(standbyMedia, { recursive: true });
    const revision = randomUUID();
    for (const item of files) {
      await verifyOfflineRendering();
      item.boot.theme.text.standbyHeadline = headline.trim();
      item.next = serializeSkin(item);
      const input = item.path + '.dashboard-' + revision + '.html';
      const name = host + '-' + item.aspect + '-' + revision + '.mp4';
      const output = join(standbyMedia, name);
      pending.push(input);
      videos[item.aspect] = name;
      await writeFile(input, item.next);
      try {
        await runFile(process.execPath, [join(directory, 'render-standby.mjs'), input, output, ffmpeg],
          { windowsHide: true, timeout: 180000 });
      } catch (error) {
        console.error('Standby renderer failed:', error.message);
        throw new Error('生成待机影片失败，继续播放上一次保存的版本。');
      }
    }
    await verifyOfflineRendering();
    for (const item of files) {
      if ((await readFile(item.path, 'utf8')) !== item.html) throw new Error('生成期间皮肤有更新，请重新保存待机提示。');
    }
    const manifest = join(standbyMedia, host + '.json');
    await commitFiles([...files, { path: manifest, next: JSON.stringify(videos) }]);
    committed = true;
    // Keep OBS bridge writes serialized with regular dashboard actions. The bridge also
    // applies the saved video on entering standby if OBS is closed or busy now.
    if (!(await state()) || changing) return { saved: true, refreshed: false };
    changing = true;
    try {
      await command('refreshStandby', host);
      return { saved: true, refreshed: true };
    } catch {
      return { saved: true, refreshed: false };
    } finally {
      changing = false;
    }
  } finally {
    if (!committed) pending.push(...Object.values(videos).map(name => join(standbyMedia, name)));
    await Promise.all(pending.map(file => rm(file, { force: true }).catch(() => {})));
    renderingStandby = false;
  }
}

function json(response, code, data) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function input(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 12000) throw new Error('请求太大。');
  }
  return JSON.parse(body);
}

const files = new Map([
  ['/', ['index.html', 'text/html']], ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/chat/audience', ['chat-view.html', 'text/html']], ['/chat/host', ['chat-view.html', 'text/html']],
  ['/chat/vr', ['chat-view.html', 'text/html']], ['/chat/view.js', ['chat-view.js', 'text/javascript']],
  ['/chat/view.css', ['chat-view.css', 'text/css']]
]);

const server = http.createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  if (request.headers.host !== address + ':' + port) return json(response, 403, { error: '仅本机访问。' });
  const url = new URL(request.url, origin);
  try {
    if (request.method === 'GET' && ['/api/chat/audience', '/api/chat/host'].includes(url.pathname)) {
      chat.subscribe(response, url.pathname.endsWith('/audience'));
      return;
    }
    if (request.method === 'GET' && files.has(url.pathname)) {
      const [file, type] = files.get(url.pathname);
      if (url.pathname === '/chat/audience') {
        // An existing OBS skin embeds this read-only view from a local file.
        response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; form-action 'none'");
      }
      response.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
      return response.end(await readFile(join(directory, file)));
    }
    if (request.method === 'GET' && url.pathname === '/api/status') {
      const [obs, relay] = await Promise.all([state(), relayState()]);
      return json(response, 200, { app: 'live-dashboard', chatIntegration: 1, token, obs, chat: chat.status(), relay, resources: resources() });
    }
    if (request.method === 'GET' && url.pathname === '/api/skin') {
      const host = url.searchParams.get('host');
      const [[landscape, portrait], [standbyLandscape, standbyPortrait]] = await Promise.all([
        loadSkin(host), loadSkin(host, 'standby')
      ]);
      const copy = landscape.boot.theme.text;
      const other = portrait.boot.theme.text;
      const standbyHeadline = standbyLandscape.boot.theme.text.standbyHeadline || '';
      return json(response, 200, { topic: copy.mast || '', notice: copy.title || '',
        standbyHeadline, mixed: copy.mast !== other.mast || copy.title !== other.title ||
          standbyHeadline !== (standbyPortrait.boot.theme.text.standbyHeadline || '') });
    }
    if (request.method !== 'POST' || url.pathname !== '/api/action') return json(response, 404, { error: '页面不存在。' });
    if (request.headers.origin !== origin || request.headers['x-dashboard-token'] !== token ||
        !request.headers['content-type']?.startsWith('application/json')) {
      return json(response, 403, { error: '请从本机中控台执行。' });
    }
    const { action, target, value, topic, notice, standbyHeadline, confirmed } = await input(request);
    if (action === 'saveStandby' && hosts.has(target)) {
      return json(response, 200, { ok: true, result: await saveStandby(target, standbyHeadline) });
    }
    if (changing) return json(response, 409, { error: '正在处理上一个操作。' });
    changing = true;
    try {
      let result;
      if (action === 'launch' && launcherTargets.has(target)) {
        if (target === 'all') await startRelay();
        await launch(target);
      }
      else if (action === 'startChat') await chat.start();
      else if (action === 'stopChat') await chat.stop();
      else if (action === 'startRelay') await startRelay();
      else if (action === 'prepareRelay') result = await prepareRelay(value);
      else if (action === 'enableRelay' && confirmed === true) result = await enableRelay();
      else if (action === 'clearRelay') await clearRelay();
      else if (action === 'format' && formats.has(target)) result = await command(action, target);
      else if (action === 'editor') await skinEditorUrl(target);
      else if (action === 'scene' && scenes.has(target)) result = await command(action, target);
      else if (action === 'setVirtualCamera' && typeof value === 'boolean') result = await command(action, '', value);
      else if (action === 'endOutput') result = await endOutput(confirmed);
      else if (action === 'refreshSkin' && hosts.has(target)) result = await command(action, target);
      else if (action === 'saveSkin' && hosts.has(target)) result = await saveSkin(target, topic, notice);
      else if ((action === 'mute' && typeof value === 'boolean') ||
               (action === 'volume' && Number.isFinite(value) && value >= -60 && value <= 0)) {
        const snapshot = await state();
        if (!snapshot?.audio?.some(source => source.name === target)) throw new Error('音源未加载。');
        result = await command(action, target, value);
      } else return json(response, 400, { error: '操作无效。' });
      return json(response, 200, { ok: true, result });
    } finally {
      changing = false;
    }
  } catch (error) {
    if (!response.headersSent) json(response, 400, { error: error.message });
    else response.end();
  }
});

server.listen(port, address, () => console.log('Dashboard listening at ' + origin));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    server.close();
    await chat.close().catch(error => console.error(error.message));
  });
}
