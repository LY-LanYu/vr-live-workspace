import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { normalizeChat, parseChatConfig } from '../直播中控台/chat.mjs';

test('normalizes UniBarrage messages and drops gifts and upstream metadata', () => {
  const f = (event) => normalizeChat('unibarrage', 'xiaohongshu', event);
  assert.deepEqual(f({ type: 'Chat', data: { name: '小红书用户', content: '你好', raw: { id: 'hidden' } } }),
    { platform: 'xiaohongshu', name: '小红书用户', text: '你好' });
  assert.equal(f({ type: 'Gift', data: { name: 'x', item: 'gift' } }), null);
  assert.throws(() => parseChatConfig('{"provider":"catbus","rooms":{"bilibili":"--help"}}'));
});

async function readChat(response) {
  let remainder = '';
  const body = response.body.getReader();
  const decoder = new TextDecoder();
  const messages = [];
  try {
    while (messages.length < 3) {
      const { value, done } = await body.read();
      if (done) break;
      remainder += decoder.decode(value, { stream: true });
      const packets = remainder.split('\n\n');
      remainder = packets.pop();
      for (const packet of packets) {
        if (packet.startsWith('event: chat\n')) messages.push(JSON.parse(packet.split('\ndata: ')[1]));
      }
    }
  } finally { await body.cancel().catch(() => {}); }
  return messages;
}

test('dashboard receives three simulated rooms and keeps platform labels in the host view', { timeout: 16000 }, async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'live-workspace-'));
  const deployment = join(scratch, 'VRChatPersonalStreaming');
  await mkdir(deployment);
  await writeFile(join(deployment, 'rooms.local.json'), JSON.stringify({ provider: 'catbus',
    rooms: { bilibili: '11', douyin: '22', xiaohongshu: '33' } }));
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const child = spawn(process.execPath, [fileURLToPath(new URL('../直播中控台/server.mjs', import.meta.url))], {
    env: { ...process.env, LOCALAPPDATA: scratch, LIVE_WORKSPACE_PORT: String(port),
      LIVE_CATBUS_ENTRY: fileURLToPath(new URL('./catbus-fixture.mjs', import.meta.url)) },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
  });
  const exit = once(child, 'exit');
  const origin = `http://127.0.0.1:${port}`;
  const abort = new AbortController();
  const deadline = setTimeout(() => abort.abort(), 11500);
  let token;
  const action = (name, valid = true) => fetch(origin + '/api/action', { method: 'POST', signal: abort.signal,
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Dashboard-Token': valid ? token : 'bad' },
    body: JSON.stringify({ action: name }) });
  try {
    let state;
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.stdout.resume();
    for (let i = 0; i < 20; i++) {
      try { state = await (await fetch(origin + '/api/status', { signal: abort.signal })).json(); break; }
      catch { await delay(100); }
    }
    assert.equal(state?.chatIntegration, 1, stderr);
    token = state.token;
    assert.equal((await action('startChat', false)).status, 403);
    const views = await Promise.all(['/chat/audience', '/chat/host', '/chat/vr'].map(path => fetch(origin + path)));
    for (const view of views) { assert.equal(view.status, 200); await view.text(); }
    assert.match(views[2].headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const feeds = await Promise.all(['/api/chat/audience', '/api/chat/host'].map(path => fetch(origin + path, { signal: abort.signal })));
    assert.equal((await action('startChat')).status, 200);
    const [publicChat, hostChat] = await Promise.all(feeds.map(readChat));
    assert.ok(publicChat.length >= 3 && hostChat.length >= 3);
    assert.ok(publicChat.every(event => Object.keys(event).sort().join() === 'name,text'));
    assert.ok(hostChat.every(event => Object.keys(event).sort().join() === 'name,platform,text'));
    for (let i = 0; i < 25; i++) {
      state = await (await fetch(origin + '/api/status', { signal: abort.signal })).json();
      if (state.chat.rooms.every(room => room.status === 'receiving')) break;
      await delay(70);
    }
    assert.equal(state.chat.rooms.filter(room => room.status === 'receiving').length, 3);
    assert.equal((await action('stopChat')).status, 200);
    state = await (await fetch(origin + '/api/status', { signal: abort.signal })).json();
    assert.equal(state.chat.active, false);
  } finally {
    clearTimeout(deadline);
    abort.abort();
    child.kill();
    await exit;
    await rm(scratch, { recursive: true, force: true });
  }
});
