// Headless Chrome smoke test for index.html (no server needed).
// Usage: node tools/smoke.mjs [path/to/index.html] [checks.js]
//   checks.js (optional) is evaluated in the page after boot; its last expression (may use await) is printed as JSON.
// Prints uncaught exceptions + console errors, layout fit at 360x740 for all 4 views, then the checks result.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const file = resolve(process.argv[2] || 'index.html');
const checks = process.argv[3] ? readFileSync(process.argv[3], 'utf8') : null;
const exe = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9400 + Math.floor(Math.random() * 400);
const ch = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'smk-'))}`,
  '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let t; for (let i = 0; i < 60 && !t; i++) { try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'); } catch { await sleep(200); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map(), errors = [];
ws.onmessage = e => { const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push('EXCEPTION: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map(a => a.value ?? a.description).join(' '));
};
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, replMode: true });
  return r.result.exceptionDetails ? 'EXC: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) : r.result.result.value; };
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: pathToFileURL(file).href }); await sleep(3500);
const fit = await ev(`[0,1,2,3].map(v=>{setView(v);const e=document.getElementById('v'+v);return v+':'+(e.scrollHeight<=e.clientHeight?'fits':'OVERFLOW '+e.scrollHeight+'/'+e.clientHeight)+(e.scrollWidth>e.clientWidth?' X-OVERFLOW':'')}).join(' ')`);
await ev('setView(0)');
const out = { fit360x740: fit, checks: checks ? await ev(checks) : null };
await sleep(300);
console.log(JSON.stringify({ errors, ...out }, null, 1));
ws.close(); ch.kill(); process.exit(errors.length ? 1 : 0);
