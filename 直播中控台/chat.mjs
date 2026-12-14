import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const platforms = new Set(['bilibili', 'douyin', 'xiaohongshu']);
const bridgeApi = 'http://127.0.0.1:8080/api/v1';
const bridgeSocket = 'ws://127.0.0.1:7777/';

const cleanText = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

export function normalizeChat(provider, platform, event) {
  if (!event || !platforms.has(platform)) return null;
  const type = String(event.type || '').toLowerCase();
  if (type !== 'chat' && type !== 'superchat') return null;
  const data = provider === 'unibarrage' ? event.data : event;
  const text = cleanText(data?.text ?? data?.content, 500);
  if (!text) return null;
  return { platform, name: cleanText(data?.user?.name ?? data?.name, 60), text };
}

export function parseChatConfig(raw) {
  const config = JSON.parse(raw.replace(/^\uFEFF/, ''));
  if (!config || !['catbus', 'unibarrage'].includes(config.provider) ||
      !config.rooms || typeof config.rooms !== 'object' || Array.isArray(config.rooms)) {
    throw new Error('请检查 rooms.local.json 中的 provider 和 rooms。');
  }
  const rooms = [];
  for (const [platform, value] of Object.entries(config.rooms)) {
    if (!platforms.has(platform) || typeof value !== 'string' || (value && !/^\d{1,30}$/.test(value))) {
      throw new Error('房间号请用字符串填写，平台为 bilibili、douyin 或 xiaohongshu。');
    }
    if (value) rooms.push({ platform, rid: value, status: 'connecting' });
  }
  if (!rooms.length) throw new Error('请在 rooms.local.json 中填写至少一个房间号。');
  return { provider: config.provider, rooms };
}

function send(response, event, data) {
  if (response.writableNeedDrain || response.destroyed) return response.destroy();
  response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function createChat(deployment) {
  const clients = new Map();
  const roomFile = join(deployment, 'rooms.local.json');
  let session;

  function broadcast(message) {
    for (const [client, audience] of clients) {
      send(client, 'chat', audience ? { name: message.name, text: message.text } : message);
    }
  }

  function accept(current, room, event) {
    if (session !== current) return;
    const message = normalizeChat(current.provider, room.platform, event);
    if (!message) return;
    room.status = 'receiving';
    broadcast(message);
  }

  const heartbeat = setInterval(() => {
    for (const client of clients.keys()) send(client, 'heartbeat', {});
  }, 15000);
  heartbeat.unref();

  function catbus(current, room) {
    // Windows .cmd launchers require a shell. Invoke the pinned JS entry directly instead.
    const defaultEntry = join(deployment, 'vendor', 'node_modules', 'catbus-cli', 'dist', 'cli', 'main.js');
    const entry = process.env.LIVE_CATBUS_ENTRY || defaultEntry;
    if (!existsSync(entry)) throw new Error('找不到 catbus。请先运行 Install-Catbus.ps1。');
    room.status = 'connecting';
    const child = spawn(process.execPath, [entry, room.platform === 'xiaohongshu' ? 'xhs' : room.platform,
      'live', 'listen', room.rid, '-o', 'jsonl'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    current.children.add(child);
    let lastError = '';
    child.stderr.on('data', chunk => { lastError = (lastError + chunk.toString('utf8')).slice(-2048); });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on('line', line => {
      if (line.length > 128000) return;
      try { accept(current, room, JSON.parse(line)); } catch { /* Malformed or unrelated output. */ }
    });
    child.once('error', () => { if (session === current) room.status = 'error'; });
    child.once('close', () => {
      lines.close();
      current.children.delete(child);
      if (session !== current) return;
      if (/"(?:code|type)"\s*:\s*"(?:AUTH|RISK_CONTROL|USAGE)/i.test(lastError)) {
        room.status = 'login-required';
        return;
      }
      room.status = 'reconnecting';
      const timer = setTimeout(() => {
        current.timers.delete(timer);
        if (session === current) {
          try { catbus(current, room); } catch { room.status = 'error'; }
        }
      }, 5000);
      current.timers.add(timer);
    });
  }

  async function uniApi(path, options) {
    const token = process.env.LIVE_UNIBARRAGE_TOKEN;
    const response = await fetch(bridgeApi + path, {
      ...options, signal: AbortSignal.timeout(3500),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    });
    if (!response.ok) throw new Error(`UniBarrage API 返回 HTTP ${response.status}。`);
    const result = await response.json();
    if (![200, 201].includes(result.code)) throw new Error('UniBarrage 未确认操作。');
    return result.data;
  }

  function connectUni(current) {
    const socket = new WebSocket(bridgeSocket);
    current.socket = socket;
    socket.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string' || data.length > 128000) return;
      try {
        const event = JSON.parse(data);
        const room = current.rooms.find(room => event.platform === room.platform && String(event.rid) === room.rid);
        if (room) accept(current, room, event);
      } catch { /* Ignore non-event packets, including pong. */ }
    });
    socket.addEventListener('close', () => {
      if (session !== current) return;
      for (const room of current.rooms) if (room.status === 'receiving') room.status = 'reconnecting';
      const timer = setTimeout(() => {
        current.timers.delete(timer);
        if (session === current) connectUni(current);
      }, 1800);
      current.timers.add(timer);
    });
    socket.addEventListener('error', () => socket.close());
  }

  async function stop() {
    const current = session;
    if (!current) return;
    session = undefined;
    for (const child of current.children) child.kill();
    for (const timer of current.timers) clearTimeout(timer);
    current.socket?.close();
    for (const client of clients.keys()) send(client, 'reset', {});
    const stopped = await Promise.allSettled([...current.owned].map(room =>
      uniApi(`/${room.platform}/${room.rid}`, { method: 'DELETE' })));
    if (stopped.some(result => result.status === 'rejected')) {
      throw new Error('部分 UniBarrage 房间未确认停止，请在 UniBarrage 中检查。');
    }
  }

  return {
    status: () => ({ provider: session?.provider, rooms: session?.rooms ?? [], active: Boolean(session) }),
    subscribe(response, audience) {
      response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' });
      clients.set(response, audience);
      response.once('close', () => clients.delete(response));
      send(response, 'ready', {});
    },
    async start() {
      if (session) return;
      const raw = await readFile(roomFile, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        throw new Error('找不到 rooms.local.json，请先复制示例文件并填写房间号。');
      });
      const config = parseChatConfig(raw);
      const current = { ...config, children: new Set(), timers: new Set(), owned: new Set() };
      session = current;
      try {
        if (current.provider === 'catbus') {
          for (const room of current.rooms) catbus(current, room);
        } else {
          const existing = await uniApi('/all');
          for (const room of current.rooms) {
            if (!Array.isArray(existing) || !existing.some(item => item.platform === room.platform && String(item.rid) === room.rid)) {
              await uniApi(`/${room.platform}`, { method: 'POST', body: JSON.stringify({ rid: room.rid }) });
              current.owned.add(room);
            }
          }
          connectUni(current);
        }
      } catch (error) {
        await stop().catch(() => {});
        throw new Error(error.message === 'fetch failed' ? 'UniBarrage 未就绪，请先启动它的本机 API 和 WebSocket。' : error.message);
      }
    },
    stop,
    async close() {
      clearInterval(heartbeat);
      for (const client of clients.keys()) client.end();
      await stop();
    }
  };
}
