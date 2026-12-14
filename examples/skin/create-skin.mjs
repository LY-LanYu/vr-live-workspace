import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [requested, first = '主播 A', second = '主播 B'] = process.argv.slice(2);
if (!requested) {
  console.error('Usage: node examples/skin/create-skin.mjs <new-directory> [host-a] [host-b]');
  process.exit(1);
}

const output = resolve(requested);
const here = fileURLToPath(new URL('.', import.meta.url));
const template = await readFile(join(here, 'overlay.template.html'), 'utf8');
await mkdir(output);
await Promise.all(['skin.css', 'skin.js'].map(file => copyFile(join(here, file), join(output, file))));
await mkdir(join(output, 'chat'));
await copyFile(new URL('../../legacy-chat.html', import.meta.url), join(output, 'chat', 'OBS-观众弹幕.html'));

for (const [host, label] of Object.entries({ lanyu: first, yuleng: second })) {
  for (const format of ['landscape', 'portrait']) {
    const directory = join(output, 'obs', host, format);
    await mkdir(directory, { recursive: true });
    for (const mode of ['live', 'standby']) {
      const theme = { host, label, text: { mast: '直播中', title: '欢迎来到直播间', standbyHeadline: '直播即将开始' } };
      const config = JSON.stringify({ mode, theme }).replaceAll('<', '\\u003c');
      const html = template.replace('__FORMAT__', format).replace('__MODE__', mode).replace('__CONFIG__', () => config);
      await writeFile(join(directory, `obs-${mode}.html`), html, 'utf8');
    }
  }
}
console.log(output);
