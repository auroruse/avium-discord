// The bot against the data on this machine: signed requests in, Discord's own limits checked on what comes out.
// node test.mjs <articles.json> <on-this-day.json> <episodes.json> <the drawn site's folder>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker, { dateCard, epochs } from './worker.js';
import commands from './commands.mjs';

const [articles, days, episodes, site] = process.argv.slice(2), read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
let down = false;
globalThis.fetch = async (url) => {
  if (down) return new Response('', { status: 500 });
  const file = url.endsWith('/articles.json') ? articles : url.endsWith('/on-this-day.json') ? days : url.endsWith('/episodes.json') ? episodes
    : url.includes('/avium-discord/') ? `${site}/${url.split('/').at(-1)}` : url.replace('https://raw.githubusercontent.com/auroruse/', '../').replace('/main/', '/');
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
// A picture the bot drew has to be in the folder it is served from.
const drawn = (u) => { const m = u.match(/\/avium-discord\/(.+)$/); if (m) assert(fs.existsSync(`${site}/${m[1]}`), u); };
function fits(r) {
  const e = r.data.embeds[0]; let total = 0;
  for (const [v, most] of [[e.title, 256], [e.description, 4096], [e.author?.name, 256], [e.footer?.text, 2048]]) if (v != null) { assert(v.length && v.length <= most, `${e.title}: ${v}`); total += v.length; }
  for (const f of e.fields) { assert(f.value.length && f.value.length <= 1024 && !f.value.endsWith('…') && !/undefined|NaN|null/.test(f.value), `${e.title}: ${f.name} ${f.value}`); total += f.name.length + f.value.length; }
  for (const u of [e.url, e.image?.url, e.thumbnail?.url, e.author?.icon_url, ...(r.data.components || []).flatMap((c) => c.components).map((c) => c.url)]) if (u) { assert(/^https:\/\//.test(u), `${e.title}: ${u}`); drawn(u); }
  assert(total <= 6000); assert(e.fields.length <= 25); return e;
}
function fitsClub(r) {
  assert.equal(r.data.flags, 1 << 15); assert(!r.data.embeds && !r.data.content);
  const box = r.data.components[0], pics = box.components.filter((c) => c.type === 12).map((c) => c.items[0].media.url);
  assert.equal(box.type, 17); assert(box.accent_color >= 0 && box.accent_color <= 0xffffff); assert(pics.length >= 1); pics.forEach(drawn); return box;
}

assert.deepEqual(await send({ type: 1 }), { type: 1 });
assert.equal(await send({ type: 1 }, true), 401);
for (const c of commands) for (const t of [c.description, ...(c.options || []).map((o) => o.description)]) assert(t.length <= 100);

// Every article, episode, club and day of the year makes a card Discord will take.
const all = { article: read(articles).filter((a) => a.type !== 'portal' && a.slug !== 'home').map((a) => a.slug), episode: read(episodes).map((e) => e.id), club: read(`${site}/clubs.json`).map((c) => c.id) }, counts = {};
for (const [kind, ids] of Object.entries(all)) { for (const id of ids) { assert(id.length <= 90); (kind === 'club' ? fitsClub : fits)(await run(kind, id)); } counts[kind] = ids.length; }
const clock = epochs(fs.readFileSync('../avium-atlas/src/ictime.ts', 'utf8')), od = read(days), eps = read(episodes), start = Date.now(), seen = new Set();
counts.daysWithSomething = 0;
for (let h = 0; h < 24 * 53; h += 1) { const e = fits(dateCard(clock, od, eps, start + h * 36e5)), key = e.thumbnail.url.slice(-9, -4); if (!seen.has(key)) { seen.add(key); if (e.fields.length > 1) counts.daysWithSomething++; } }
counts.days = seen.size;

// Colleges, and Arterra's clubs, are never found.
const teams = read('../avium-football-engine/src/data/teams.json'), known = new Set(all.club);
for (const t of teams.filter((t) => t.group === 'All-Nichirin Collegiate Championship' || t.file === 'ARTERRA' || t.file === 'AVIUM')) assert(!known.has(t.id), t.name);

// Next Episode walks the whole reading order.
let r = await run('episode'), n = 1; const nextOf = (x) => x.data.components[0].components.find((c) => c.custom_id);
while (nextOf(r)) { r = await send({ type: 3, data: { custom_id: nextOf(r).custom_id } }); assert.equal(r.data.flags, 64); n++; }
counts.readingOrder = n;

for (const [k, q] of [['article', 'makinami'], ['article', 'koin war'], ['episode', 'suffer'], ['club', 'spk'], ['club', 'kanagawa']]) console.log(`${k} "${q}":`, (await list(k, q)).slice(0, 4).map((c) => c.name).join(' | '));
assert.equal((await run('article', 'zzzzqq')).data.flags, 64);
if (process.env.SHOW) for (const [k, v] of [['date'], ['article', 'suiren-makinami'], ['article', 'karjania'], ['article', 'tsukumo-group'], ['episode', 'suffer'], ['club', 'spk']]) console.log(JSON.stringify((await run(k, v)).data, null, 1));
down = true;
assert.equal((await run('article', 'makinami')).data.embeds.length, 1);   // kept copy
console.log('ok', counts);
