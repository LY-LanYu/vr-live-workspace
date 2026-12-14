import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('Windows installation keeps room settings and upgrades the existing left-hand chat overlay',
  { skip: process.platform !== 'win32' }, async () => {
    const root = await mkdtemp(join(tmpdir(), 'live-install-test-'));
    const deploy = join(root, 'VRChatPersonalStreaming');
    const chat = join(deploy, 'skins', 'example', 'chat');
    const dp = join(deploy, 'DesktopPlus', 'DesktopPlus');
    const rooms = join(deploy, 'rooms.local.json');
    const legacy = join(chat, 'OBS-观众弹幕.html');
    const config = join(dp, 'config.ini');
    const original = '[Overlay1]\r\nOrigin=LeftHand\r\nBrowserURL=file:///C:/example/chat/OBS-page.html#vr\r\n';
    const shell = join(process.env.WINDIR, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const installer = fileURLToPath(new URL('../Install-OpenWorkspace.ps1', import.meta.url));
    const install = () => spawnSync(shell, ['-NoProfile', '-File', installer], {
      env: { ...process.env, LOCALAPPDATA: root }, timeout: 15000, windowsHide: true, encoding: 'utf8'
    });
    try {
      await mkdir(chat, { recursive: true });
      await mkdir(dp, { recursive: true });
      await writeFile(legacy, 'legacy chat');
      await writeFile(config, original);
      const first = install();
      assert.equal(first.status, 0, first.stderr);
      assert.match(await readFile(legacy, 'utf8'), /127\.0\.0\.1:7332\/chat\//);
      assert.match(await readFile(config, 'utf8'), /Origin=LeftHand\r\nBrowserURL=http:\/\/127\.0\.0\.1:7332\/chat\/vr/);
      await writeFile(rooms, '{"provider":"catbus","rooms":{"bilibili":"123"}}');
      const second = install();
      assert.equal(second.status, 0, second.stderr);
      assert.equal(JSON.parse(await readFile(rooms, 'utf8')).rooms.bilibili, '123');
      assert.equal(await readFile(legacy + '.before-open-workspace', 'utf8'), 'legacy chat');
      assert.equal(await readFile(config + '.before-open-workspace', 'utf8'), original);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
