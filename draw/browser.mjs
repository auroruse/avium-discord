// A headless Chrome driven over its own debugging socket: opens pages of HTML and photographs them.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));

export async function browser(tabs = 4) {
  if (!CHROME) throw new Error('No Chrome found: set CHROME');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bird-'));
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--hide-scrollbars', '--allow-file-access-from-files', '--no-first-run', '--no-sandbox', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, no) => {
    let log = ''; const t = setTimeout(() => no(new Error(`Chrome did not start: ${log.slice(-400)}`)), 30000);
    proc.stderr.on('data', (d) => { log += d; const m = log.match(/ws:\/\/\S+/); if (m) { clearTimeout(t); ok(m[0]); } });
  });
  const ws = new WebSocket(url), waiting = new Map(), loads = new Map(); let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); }
    else if (m.method === 'Page.loadEventFired') loads.get(m.sessionId)?.();
  };
  const call = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  const free = [], queue = [];
  for (let i = 0; i < tabs; i++) {
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    await call('Page.enable', {}, sessionId);
    await call('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }, sessionId);
    free.push({ sessionId, file: path.join(dir, `page-${i}.html`) });
  }
  return {
    /** One page's picture, as a PNG. */
    async shoot({ html, width, height }) {
      const tab = free.pop() || await new Promise((ok) => queue.push(ok));
      try {
        fs.writeFileSync(tab.file, html);
        await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, tab.sessionId);
        const loaded = new Promise((ok, no) => { const t = setTimeout(() => no(new Error('A page did not load')), 30000); loads.set(tab.sessionId, () => { clearTimeout(t); ok(); }); });
        await call('Page.navigate', { url: pathToFileURL(tab.file).href }, tab.sessionId);
        await loaded;
        await call('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => 1)', awaitPromise: true }, tab.sessionId);
        const { data } = await call('Page.captureScreenshot', { format: 'png' }, tab.sessionId);
        return Buffer.from(data, 'base64');
      } finally { const next = queue.shift(); next ? next(tab) : free.push(tab); }
    },
    async close() { ws.close(); proc.kill(); await new Promise((r) => proc.once('exit', r)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); },
  };
}
