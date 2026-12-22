// The bot against the data on this machine: signed requests in, Discord's own limits checked on what comes out.
// node test.mjs <a file of the Talopedia's articles.json> <a file of the Anthology's episodes.json>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from './worker.js';
import commands from './commands.mjs';

const [articles, episodes] = process.argv.slice(2);
let down = false;
globalThis.fetch = async (url) => {
  if (down) return new Response('', { status: 500 });
  const file = url.endsWith('/articles.json') ? articles : url.endsWith('/episodes.json') ? episodes : url.replace('https://raw.githubusercontent.com/auroruse/', '../').replace('/main/', '/');
  return new Response(fs.readFileSync(file));
};
const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const hex = (b) => Buffer.from(b).toString('hex'), env = { PUBLIC_KEY: hex(await crypto.subtle.exportKey('raw', keys.publicKey)) };
async function send(body, forge) {
  const text = JSON.stringify(body), time = '1', sig = hex(await crypto.subtle.sign('Ed25519', keys.privateKey, new TextEncoder().encode(time + text)));
  const r = await worker.fetch(new Request('https://x/', { method: 'POST', body: forge ? `${text} ` : text, headers: { 'x-signature-ed25519': sig, 'x-signature-timestamp': time } }), env);
  return r.status === 200 ? r.json() : r.status;
}
const run = (name, value) => send({ type: 2, data: { name, options: value == null ? [] : [{ name: 'name', value }] } });
const list = (name, value) => send({ type: 4, data: { name, options: [{ name: 'name', value, focused: true }] } }).then((r) => r.data.choices);
function fits(r) {
  const e = r.data.embeds[0]; let total = 0;
  for (const [v, most] of [[e.title, 256], [e.description, 4096], [e.author?.name, 256], [e.footer?.text, 2048]]) if (v != null) { assert(v.length && v.length <= most, `${e.title}: ${v}`); total += v.length; }
  for (const f of e.fields) { assert(f.value.length && f.value.length <= 1024 && !f.value.endsWith('…'), `${e.title}: ${f.name}`); total += f.name.length + f.value.length; }
  for (const u of [e.url, e.image?.url, e.thumbnail?.url, e.author?.icon_url]) if (u) assert(/^https:\/\//.test(u), `${e.title}: ${u}`);
  assert(total <= 6000); assert(e.fields.length <= 25); return e;
}

assert.deepEqual(await send({ type: 1 }), { type: 1 });
assert.equal(await send({ type: 1 }, true), 401);
for (const c of commands) for (const t of [c.description, ...(c.options || []).map((o) => o.description)]) assert(t.length <= 100);

// Every article, every episode and every club makes a card Discord will take.
const counts = {};
for (const kind of ['article', 'episode', 'club']) {
  const ids = kind === 'article' ? JSON.parse(fs.readFileSync(articles)).filter((a) => a.type !== 'portal' && a.slug !== 'home').map((a) => a.slug)
    : kind === 'episode' ? JSON.parse(fs.readFileSync(episodes)).map((e) => e.id)
      : JSON.parse(fs.readFileSync('../avium-football-engine/src/data/teams.json')).filter((t) => !['AVIUM', 'ARTERRA'].includes(t.file) && t.group !== 'All-Nichirin Collegiate Championship').map((t) => t.id);
  let bare = [];
  for (const id of ids) { assert(id.length <= 90); const e = fits(await run(kind, id)); if (kind === 'club' && !e.fields.some((f) => f.name === 'Starting XI')) bare.push(e.title); }
  counts[kind] = ids.length; if (bare.length) console.log('clubs with no squad shown:', bare.join(', '));
}
// Colleges are never found, by name or by id.
const college = JSON.parse(fs.readFileSync('../avium-football-engine/src/data/teams.json')).find((t) => t.group === 'All-Nichirin Collegiate Championship');
assert((await list('club', college.name)).every((c) => c.value !== college.id));
assert.equal((await run('club', college.id)).data.flags, 64);

// Next Episode walks the whole reading order.
let r = await run('episode'), n = 1;
while (r.data.components) { r = await send({ type: 3, data: { custom_id: r.data.components[0].components[0].custom_id } }); assert.equal(r.data.flags, 64); n++; }
counts.readingOrder = n;

for (const [k, q] of [['article', 'makinami'], ['article', 'koin war'], ['episode', 'suffer'], ['club', 'spk'], ['club', 'kanagawa'], ['club', '']]) console.log(`${k} "${q}":`, (await list(k, q)).slice(0, 4).map((c) => c.name).join(' | '));
assert.equal((await run('article', 'zzzzqq')).data.flags, 64);
console.log(JSON.stringify((await run('date')).data.embeds[0]));
console.log(JSON.stringify((await run('club', 'spartak kanagawa')).data.embeds[0], null, 1));
const t0 = process.cpuUsage(); await run('club', 'spk'); console.log('cpu ms, warm club:', process.cpuUsage(t0).user / 1000);
down = true;
assert.equal((await run('article', 'makinami')).data.embeds.length, 1);   // kept copy
console.log('ok', counts);
