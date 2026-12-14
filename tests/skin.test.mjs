import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('generates both hosts, both OBS formats and safe editable metadata', async () => {
  const root = await mkdtemp(join(tmpdir(), 'live-skin-test-'));
  const out = join(root, 'example');
  const generator = fileURLToPath(new URL('../examples/skin/create-skin.mjs', import.meta.url));
  const label = '测试 </script> <b>A</b>';
  const generate = () => spawnSync(process.execPath, [generator, out, label, '第二位主播'], { encoding: 'utf8' });
  try {
    const result = generate();
    assert.equal(result.status, 0, result.stderr);
    for (const host of ['lanyu', 'yuleng']) {
      for (const format of ['landscape', 'portrait']) {
        for (const mode of ['live', 'standby']) {
          const html = await readFile(join(out, 'obs', host, format, `obs-${mode}.html`), 'utf8');
          const metadata = JSON.parse(html.match(/<script id="embedded-config" type="application\/json">([\s\S]*?)<\/script>/)[1]);
          assert.equal(metadata.theme.host, host);
          assert.equal(metadata.theme.label, host === 'lanyu' ? label : '第二位主播');
          assert.equal(metadata.mode, mode);
          assert.ok(html.includes(`data-format="${format}"`) && html.includes(`data-scene="${mode}"`));
          assert.ok(metadata.theme.text.mast && metadata.theme.text.standbyHeadline);
        }
      }
    }
    assert.match(await readFile(join(out, 'skin.js'), 'utf8'), /127\.0\.0\.1:7332\/chat\/audience/);
    assert.notEqual(generate().status, 0, 'An existing output directory must not be overwritten.');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
