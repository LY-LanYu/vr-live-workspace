import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [input, output, ffmpeg] = process.argv.slice(2);
const skin = process.env.LIVE_WORKSPACE_SKINS || join(process.env.LOCALAPPDATA, 'VRChatPersonalStreaming', 'skins', 'default');
const tools = join(skin, 'tools');
const { encoder } = await import(pathToFileURL(join(tools, 'render-video.mjs')).href);
const { chromium } = await import(pathToFileURL(join(tools, 'node_modules', 'playwright-core', 'index.mjs')).href);
const browser = await chromium.launch({ headless: true, channel: 'msedge' });

try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(input).href, { waitUntil: 'load' });
  const { width, height, duration } = await page.evaluate(async () => {
    await window.overlayFontsReady;
    const stage = document.getElementById('stage');
    return { width: stage.offsetWidth, height: stage.offsetHeight, duration: window.overlayStandbyDuration() };
  });
  await page.setViewportSize({ width, height });

  // The original loop plays on a 30 FPS OBS canvas.
  const fps = 30;
  const session = await page.context().newCDPSession(page);
  const movie = encoder(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-n', '-f', 'image2pipe', '-framerate', String(fps),
    '-vcodec', 'mjpeg', '-i', 'pipe:0', '-an', '-vf',
    'scale=in_range=full:out_range=limited:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-threads', '3', '-movflags', '+faststart', output]);
  try {
    for (let frame = 0; frame < Math.ceil(duration * fps); frame++) {
      await page.evaluate(({ frame, fps }) => {
        window.renderFrame(frame, fps, 'standby');
        for (const animation of document.getAnimations()) {
          animation.pause();
          animation.currentTime = frame * 1000 / fps;
        }
      }, { frame, fps });
      const shot = await session.send('Page.captureScreenshot', { format: 'jpeg', quality: 96, optimizeForSpeed: true });
      await movie.write(Buffer.from(shot.data, 'base64'));
    }
    movie.end();
    await movie.done;
  } catch (error) {
    movie.abort();
    await movie.done.catch(() => {});
    throw error;
  }
} finally {
  await browser.close();
}
