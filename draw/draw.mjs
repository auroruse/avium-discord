// Draws every picture the bot's cards use and writes the site that serves them (GitHub Pages; .github/workflows/draw.yml):
//
//   clubs.json                 every club the bot knows: its names, league, ground, colour and its two pictures
//   clubs/<id>-<hash>.webp     its lineup, and <id>-<hash>-b.webp its bench and last season
//   pictures.json, logos/      which articles' pictures are logos (set small, on a ground they show up on) or dead links
//   days/<MM-DD>.png           a calendar leaf for each day of the year
//
//   node draw/draw.mjs --engine <the engine's folder> --out <folder> [--talopedia <address>] [--only <club code>]
//
// Only what changed is drawn: a picture's name carries a hash of all that is on it. One no longer in use is kept for
// KEEP days, for the messages already in Discord. Exits having written `changed` to GITHUB_OUTPUT.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { browser } from './browser.mjs';
import { leaf, lineup, sheet } from './pages.mjs';

const VERSION = 1, KEEP = 60;   // raise VERSION when pages.mjs changes how a picture looks
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const ENGINE = path.resolve(arg('engine', '../avium-football-engine')), OUT = path.resolve(arg('out', 'site')), TALOPEDIA = arg('talopedia', 'https://auroruse.github.io/the-talopedia/'), ONLY = arg('only');
const ATLAS = 'https://raw.githubusercontent.com/auroruse/avium-atlas/main/src/data/nations.tsv';
const hash = (...parts) => { const h = crypto.createHash('sha1'); for (const p of parts) h.update(p); return h.digest('hex').slice(0, 10); };
const json = (file, none) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : none);
const get = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`${r.status} from ${url}`); return r; };
const write = (name, value) => { const text = JSON.stringify(value), file = path.join(OUT, name), same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text; if (!same) fs.writeFileSync(file, text); return !same; };
for (const d of ['clubs', 'logos', 'days', '.work/flags']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
let changed = false;

/* ---------- Flags ---------- */

// The map's nations by their three-letter code. Rows can share one (Elvester and Noradia are both ELV): the first is the
// home country's, and its flag stands. A colony without a flag is passed over; and two that are gone but still have men.
async function flags() {
  const [head, ...rows] = (await (await get(ATLAS)).text()).replace(/\r/g, '').trim().split('\n').map((l) => l.split('\t'));
  const at = (k) => head.indexOf(k), out = new Map([['TUR', '/assets/flags/turulia.png'], ['LVO', '/assets/flags/livonia.png']]);
  for (const r of rows) if (r[at('SLUG')] && r[at('FLAG')] && !out.has(r[at('ALPHA-3 CODE')])) out.set(r[at('ALPHA-3 CODE')], r[at('FLAG')]);
  const local = new Map();
  await Promise.all([...out].map(async ([code, src]) => {
    try {
      const b = Buffer.from(await (await get(new URL(src.replace(/^\//, ''), TALOPEDIA))).arrayBuffer()), file = path.join(OUT, '.work/flags', `${code}.png`);
      fs.writeFileSync(file, await sharp(b).resize(120, 80, { fit: 'cover' }).png().toBuffer());
      local.set(code, { url: pathToFileURL(file).href, hash: hash(b) });
    } catch (e) { console.log(`flag ${code}: ${e.message}`); }
  }));
  return local;
}

/* ---------- Clubs ---------- */

/** Each club's latest filed league season, by the club's name: the engine's own reading of its archive. `groupOf` is the
    league each club is in now, by its name: a season's report can carry a short name (KPL), and then it goes by its clubs'. */
async function seasons(nameKey, { seasonMd, seasonTsv }, groupOf, leagues) {
  const out = new Map(), root = path.join(ENGINE, 'public/avium/pstats');
  for (const comp of fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
    const year = fs.readdirSync(path.join(root, comp)).map((f) => f.match(/^(\d{4})\.json$/)?.[1]).filter(Boolean).sort().at(-1);
    if (!year) continue;
    const doc = json(path.join(root, comp, `${year}.json`)), md = seasonMd(doc) || '', at = md.indexOf('## Final Table');
    if (at < 0) continue;   // a cup, or a league in conferences
    // The scorers: the leaderboard whose figure is G.
    const board = (seasonTsv(doc) || '').split('\n').map((l) => l.split('\t')), g = board[0].indexOf('G'), top = new Map();
    if (g > 0) { const team = board[0].lastIndexOf('TEAM', g), man = board[0].lastIndexOf('PLAYER', g); for (const r of board.slice(1)) if (r[team] && +r[g] && !top.has(r[team])) top.set(r[team], { name: r[man], goals: +r[g] }); }
    const table = md.slice(at).split('\n').slice(1), end = table.findIndex((l) => /^## /.test(l));
    const cells = (l) => l.split('|').map((x) => x.replace(/\*\*/g, '').trim()), rows = (end < 0 ? table : table.slice(0, end));
    const head = cells(rows.find((l) => /\|\s*(P|GP|MP)\s*\|/.test(l)) || '').map((h) => h.toUpperCase());
    const col = (...names) => head.findIndex((h) => names.includes(h)), w = col('W'), d = col('D'), l = col('L'), gf = col('GF', 'F'), ga = col('GA', 'A');
    if ([w, d, l, gf, ga].some((i) => i < 0)) { console.log(`season ${comp} ${year}: columns not known (${head.join(' ')})`); continue; }
    const sides = rows.map(cells).filter((c) => /^\d+$/.test(c[1] || '')), votes = new Map();
    for (const c of sides) { const g = groupOf.get(nameKey(c[2])); if (g) votes.set(g, (votes.get(g) || 0) + 1); }
    const title = nameKey((md.match(/^# (.+)$/m)?.[1] || '').replace(/ \d{4}\b.*$/, ''));
    const league = leagues.find((l) => nameKey(l.name) === title)?.name || [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!league) continue;
    for (const c of sides) {
      const key = nameKey(c[2]), had = out.get(key);
      if (had && had.year >= +year) continue;
      out.set(key, { year: +year, season: `${year - 1}/${String(year).slice(2)}`, league, pos: +c[1], w: +c[w], d: +c[d], l: +c[l], gf: +c[gf], ga: +c[ga], top });
    }
  }
  return out;
}

async function clubs(shoot, flag) {
  const src = (f) => import(pathToFileURL(path.join(ENGINE, 'src/data', f)).href);
  const { bookClubs } = await src('finance.js'), files = await src('seasonfile.js'), { nameKey } = await src('value.js');
  const rec = Object.fromEntries(['players', 'managers', 'teams', 'leagues'].map((k) => [k, json(path.join(ENGINE, 'src/data', `${k}.json`))]));
  const byId = (rows) => new Map(rows.map((r) => [r.id, r])), players = byId(rec.players), managers = byId(rec.managers);
  const slots = new Map(fs.readFileSync(path.join(ENGINE, 'src/presets/Slots.tsv'), 'utf8').replace(/\r/g, '').trim().split('\n').slice(1).map((l) => l.split('\t')).map((r) => [r[0], r.slice(3, 14)]));
  const names = (t) => [t.name, ...(t.formerly || []).map((f) => f?.name ?? f)], ours = bookClubs(rec);
  const last = await seasons(nameKey, files, new Map(ours.flatMap((t) => names(t).map((n) => [nameKey(n), t.group]))), rec.leagues), out = [], jobs = []; let lasts = 0;
  // A name's surname is its capitals; a man of one name has only those.
  const isCaps = (w) => w === w.toUpperCase() && /\p{L}/u.test(w);
  const surname = (name) => name.split(' ').filter(isCaps).join(' ') || name.toUpperCase();
  const plainName = (name) => name.split(' ').map((w) => (isCaps(w) && w.length > 1 ? w.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : w)).join(' ');
  for (const t of ours.filter((x) => !ONLY || x.code === ONLY)) {
    const man = (v) => { const p = v && players.get(v?.id ?? v); return p ? { name: surname(p.name), ovr: Math.round(p.ovr), nat: p.nat } : null; };
    const s = names(t).map((n) => last.get(nameKey(n))).find(Boolean), { top, year, ...line } = s || {};
    const boss = managers.get(t.manager?.id ?? t.manager);
    const card = { name: t.name, home: /^#[0-9a-f]{6}$/i.test(t.home || '') ? t.home : '#33407f', ovr: Math.round(+t.ovr), formation: t.formation, style: t.style, manager: boss ? plainName(boss.name) : '',
      slots: slots.get(t.formation) || slots.get('4-4-2'), men: (t.squad || []).map(man), last: s && ++lasts ? { ...line, scorer: top.get(t.code) || null } : null };
    const badge = path.join(ENGINE, 'public/avium/badges', `${t.code}.png`), hasBadge = fs.existsSync(badge);
    const id = `${t.id}-${hash(String(VERSION), JSON.stringify(card), hasBadge ? fs.readFileSync(badge) : '', ...card.men.map((m) => (m && flag.get(m.nat)?.hash) || ''))}`;
    for (const m of card.men) if (m) m.flag = flag.get(m.nat)?.url;
    card.badge = hasBadge ? pathToFileURL(badge).href : null;
    const [ground, place] = [t.stadium, t.location].map((x) => String(x || '').replace(/\s*\([\d,.]+\)\s*$/, ''));
    const fonts = pathToFileURL(path.join(ENGINE, 'src/fonts')).href, pics = [[`clubs/${id}.webp`, lineup(card, fonts)], [`clubs/${id}-b.webp`, sheet(card, fonts)]].filter(([, p]) => p);
    out.push({ id: t.id, code: t.code, name: t.name, league: t.group || '', ground, place, home: card.home, badge: hasBadge, pictures: pics.map(([f]) => f) });
    for (const [f, page] of pics) if (!fs.existsSync(path.join(OUT, f))) jobs.push([f, page]);
  }
  await Promise.all(jobs.map(async ([f, page]) => fs.writeFileSync(path.join(OUT, f), await sharp(await shoot(page)).webp({ quality: 88 }).toBuffer())));
  console.log(`clubs: ${out.length}, pictures drawn: ${jobs.length}, with a last season: ${lasts}`);
  return { out, drew: jobs.length };
}

/* ---------- Articles' pictures ---------- */

async function pictures() {
  const was = json(path.join(OUT, 'pictures.json'), {}), now = {};
  const all = (await (await get(new URL('articles.json', TALOPEDIA))).json()).filter((a) => a.picture && a.type !== 'portal'), queue = [...all];
  const look = async (a) => {
    const had = was[a.slug];
    if (had?.of === a.picture && had.kind !== 'dead' && (!had.src || fs.existsSync(path.join(OUT, had.src)))) { now[a.slug] = had; return; }
    try {
      const b = Buffer.from(await (await get(new URL(a.picture, TALOPEDIA))).arrayBuffer()), { isOpaque } = await sharp(b).stats();
      // A portrait cut out of its background is still a portrait.
      if (isOpaque || a.type === 'character') { now[a.slug] = { of: a.picture, kind: 'photo' }; return; }
      const mark = await sharp(b, { density: 200 }).ensureAlpha().trim().resize(250, 250, { fit: 'inside' }).png().toBuffer();
      // How light the mark is, off the pixels that show, decides the ground it is set on.
      const px = await sharp(mark).raw().toBuffer(); let sum = 0, n = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128) { sum += (px[i] + px[i + 1] + px[i + 2]) / 3; n++; }
      const src = `logos/${a.slug}-${hash(b)}.png`;
      fs.writeFileSync(path.join(OUT, src), await sharp({ create: { width: 320, height: 320, channels: 4, background: n && sum / n > 170 ? '#1e2152' : '#ffffff' } }).composite([{ input: mark, gravity: 'centre' }]).png().toBuffer());
      now[a.slug] = { of: a.picture, kind: 'logo', src };
    } catch (e) { now[a.slug] = { of: a.picture, kind: 'dead' }; console.log(`picture ${a.slug}: ${e.message}`); }
  };
  await Promise.all(Array.from({ length: 8 }, async () => { while (queue.length) await look(queue.pop()); }));
  const out = Object.fromEntries(Object.entries(now).sort()), count = (k) => Object.values(out).filter((p) => p.kind === k).length;
  console.log(`articles' pictures: ${count('photo')} photographs, ${count('logo')} logos, ${count('dead')} dead`);
  return out;
}

/* ---------- All of it ---------- */

const flag = await flags(), b = await browser();
try {
  const fonts = pathToFileURL(path.join(ENGINE, 'src/fonts')).href;
  await Promise.all(Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i))).map(async (d) => {
    const f = path.join(OUT, 'days', `${d.toISOString().slice(5, 10)}.png`);
    if (!fs.existsSync(f)) { fs.writeFileSync(f, await sharp(await b.shoot(leaf(d.getUTCMonth() + 1, d.getUTCDate(), fonts))).png({ palette: true }).toBuffer()); changed = true; }
  }));
  const c = await clubs(b.shoot, flag);
  if (!c.out.length) throw new Error('No clubs were read');
  if (!ONLY && write('clubs.json', c.out)) changed = true;
  if (c.drew) changed = true;
} finally { await b.close(); }
if (!ONLY && write('pictures.json', await pictures())) changed = true;

// What is in use today is marked so, and what has not been for KEEP days goes.
if (!ONLY) {
  const seen = json(path.join(OUT, '.work/seen.json'), {}), today = new Date().toISOString().slice(0, 10), old = new Date(Date.now() - KEEP * 864e5).toISOString().slice(0, 10);
  for (const f of [...json(path.join(OUT, 'clubs.json')).flatMap((c) => c.pictures), ...Object.values(json(path.join(OUT, 'pictures.json'))).map((p) => p.src).filter(Boolean)]) seen[f] = today;
  for (const d of ['clubs', 'logos']) for (const n of fs.readdirSync(path.join(OUT, d))) { const f = `${d}/${n}`; seen[f] ||= today; if (seen[f] < old) { fs.rmSync(path.join(OUT, f)); delete seen[f]; } }
  fs.writeFileSync(path.join(OUT, '.work/seen.json'), JSON.stringify(seen));
}
console.log(changed ? 'changed' : 'nothing changed');
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
