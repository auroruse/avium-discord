// Avium's Discord bot: four commands answered from what the sites already publish. Nothing is stored here and nothing
// has to stay running: Discord sends each command to this Cloudflare Worker as a request, and the answer is the message.
//
//   /article   a page of the Talopedia          (its articles.json)
//   /episode   an episode of the Anthology      (its episodes.json), with a button to the next in the reading order
//   /date      the date in Avium now            (the Atlas's clock, src/ictime.ts on main)
//   /club      a club's squad and ratings       (the Football Engine's records on main)
//
// The command list is commands.mjs; setup.mjs registers it, deploys this and points Discord at it.
const PAGES = 'https://auroruse.github.io', RAW = 'https://raw.githubusercontent.com/auroruse';
const TALOPEDIA = `${PAGES}/the-talopedia/`, ANTHOLOGY = `${PAGES}/avium-anthology/`, ENGINE = `${PAGES}/avium-football-engine/`;
const SRC = {
  articles: `${TALOPEDIA}articles.json`,
  episodes: `${ANTHOLOGY}episodes.json`,
  clock: `${RAW}/avium-atlas/main/src/ictime.ts`,
  teams: `${RAW}/avium-football-engine/main/src/data/teams.json`,
  leagues: `${RAW}/avium-football-engine/main/src/data/leagues.json`,
  sheet: (file) => `${RAW}/avium-football-engine/main/src/presets/${file}.tsv`,
};
const KEEP = 300;   // seconds a source is kept before it is asked for again

/* ---------- Sources ---------- */

const kept = new Map();
/** A source, read once and kept for KEEP seconds. When it cannot be read again, the last copy stands. */
async function source(url, parse) {
  const had = kept.get(url);
  if (had && Date.now() - had.at < KEEP * 1000) return had.value;
  try {
    const r = await fetch(url, { cf: { cacheTtl: KEEP, cacheEverything: true } });
    if (!r.ok) throw new Error(`${r.status} from ${url}`);
    const value = parse(await r.text());
    kept.set(url, { at: Date.now(), value });
    return value;
  } catch (e) {
    if (had) return had.value;
    throw e;
  }
}

const articles = () => source(SRC.articles, (t) => JSON.parse(t).filter((a) => a.type !== 'portal' && a.slug !== 'home')
  .map((a) => ({ id: a.slug, name: a.title, find: fold(a.title), ...a })));
const episodes = () => source(SRC.episodes, (t) => JSON.parse(t)
  .map((e) => { const name = [e.title, [e.series, e.code].filter(Boolean).join(' ')].join(' · '); return { ...e, name, find: fold(name) }; }));

/** The clubs of Avium. National sides are left out, and Arterra's clubs, and the colleges, whose ratings the app hides. */
async function clubs() {
  const colleges = await source(SRC.leagues, (t) => new Set(JSON.parse(t).filter((l) => l.college).map((l) => l.name)));
  const all = await source(SRC.teams, (t) => {
    const rows = JSON.parse(t), other = new Set(rows.filter((x) => x.file === 'ARTERRA').map((x) => x.code));
    return rows.filter((x) => x.file !== 'AVIUM' && x.file !== 'ARTERRA' && !other.has(x.nation))
      .map((x) => ({ id: x.id, name: x.name, find: `${fold(x.name)} ${x.code.toLowerCase()}`, code: x.code, file: x.file, ovr: x.ovr, league: x.group, location: x.location, stadium: x.stadium, style: x.style, formation: x.formation, home: x.home }));
  });
  return all.filter((x) => !colleges.has(x.league));
}

/* ---------- Search ---------- */

/** A name as it is searched: lower case, no accents, so "kitta" and "tohara" find Kitta and Tōhara. */
export const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The rows a search finds, best first: the name itself, then names it opens, then words it opens, then anywhere in one. */
export function search(rows, text, most = 25) {
  const q = fold(text);
  if (!q) return rows.slice(0, most);
  const words = q.split(' ');
  const score = (r) => (r.find === q ? 0 : r.find.startsWith(q) ? 1 : ` ${r.find}`.includes(` ${q}`) ? 2 : words.every((w) => ` ${r.find}`.includes(` ${w}`)) ? 3 : words.every((w) => r.find.includes(w)) ? 4 : 9);
  return rows.map((r, i) => ({ r, i, s: score(r) })).filter((x) => x.s < 9).sort((a, b) => a.s - b.s || a.i - b.i).slice(0, most).map((x) => x.r);
}
/** What was picked from the list, by its id, else the best match for what was typed. */
const pick = (rows, text) => rows.find((r) => r.id === text) || search(rows, text, 1)[0];

/* ---------- Messages ---------- */

const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const field = (name, value, inline = true) => (value ? [{ name, value: cut(String(value), 1024), inline }] : []);
const image = (path, base) => (path ? { url: new URL(path, base).href } : undefined);
const say = (data) => ({ type: 4, data: { allowed_mentions: { parse: [] }, ...data } });
const quiet = (content) => say({ content, flags: 64 });   // seen only by whoever asked

function articleCard(a) {
  return say({ embeds: [{
    ...(a.nations ? { author: { name: cut(a.nations.join(', '), 256), icon_url: image(a.flag, TALOPEDIA)?.url } } : {}),
    title: cut(a.title, 256), url: new URL(a.slug, TALOPEDIA).href, description: a.lede || undefined, color: 0x6485d1,
    fields: field('Category', a.category), image: image(a.picture, TALOPEDIA),
    footer: { text: 'The Talopedia', icon_url: `${TALOPEDIA}apple-touch-icon.png` },
  }] });
}

const TIER = { required: 'Required', recommended: 'Recommended', optional: 'Optional' };
function episodeCard(e, all, flags) {
  const line = all.filter((x) => x.order != null), next = e.order != null && line.find((x) => x.order === e.order + 1);
  return say({ flags, embeds: [{
    author: { name: cut([e.series, e.code].filter(Boolean).join('  ·  '), 256), icon_url: image(e.flag, ANTHOLOGY)?.url },
    title: cut(e.title, 256), url: new URL(e.url, ANTHOLOGY).href, description: e.lede ? `*${e.lede.replace(/\*/g, '')}*` : undefined, color: 0x7fa8ff,
    fields: [
      ...field('Set', e.set), ...field('Length', `${e.words.toLocaleString('en')} words`), ...field(e.writers.length > 1 ? 'Writers' : 'Writer', e.writers.join(', ')),
      ...field('Reading Order', e.order != null && `${e.order + 1} of ${line.length} (${TIER[e.tier]})`),
    ],
    image: image(e.picture, ANTHOLOGY), footer: { text: 'Avium Anthology', icon_url: `${ANTHOLOGY}avatar.png` },
  }],
  ...(next ? { components: [{ type: 1, components: [{ type: 2, style: 2, label: 'Next Episode', custom_id: `episode:${next.id}` }] }] } : {}) });
}

/** The Atlas's clock table, read off its source: each row is where the calendar stood on a real date, and its pace. */
export const epochs = (ts) => {
  const rows = [...ts.matchAll(/\{\s*ooc:\s*'([^']+)',\s*ic:\s*'([^']+)',\s*daysPerYear:\s*([\d.]+)\s*\}/g)].map((m) => ({ ooc: Date.parse(m[1]), ic: Date.parse(m[2]), daysPerYear: +m[3] }));
  if (!rows.length || rows.some((r) => !(r.ooc && r.ic && r.daysPerYear))) throw new Error("the Atlas's clock could not be read");
  return rows;
};
export function dateIn(rows, now) {
  const e = rows.filter((r) => r.ooc <= now).at(-1) || rows[0], pace = 365.2425 / e.daysPerYear;
  const date = new Date(e.ic + (now - e.ooc) * pace);
  return { date, pace, newYear: now + (Date.UTC(date.getUTCFullYear() + 1, 0, 1) - date) / pace };
}
function dateCard(rows) {
  const { date, pace, newYear } = dateIn(rows, Date.now());
  return say({ embeds: [{
    title: date.toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }), color: 0x7fa8ff,
    fields: [...field('Pace', `${+pace.toFixed(1)} days to each real day`), ...field(`${date.getUTCFullYear() + 1} Begins`, `<t:${Math.round(newYear / 1000)}:F>`)],
    footer: { text: 'Avium Atlas' },
  }] });
}

/** A sheet's "(82) Peter BALÁŽ [COR]" as a line of a squad. */
const man = (cell) => { const m = cell.match(/^\((\d+)\)\s*(.+?)(?:\s*\[(\w+)\])?$/); return m ? `**${m[1]}** ${m[2]}${m[3] ? ` (${m[3]})` : ''}` : cell; };
export function clubCard(c, tsv) {
  const [head, ...rows] = tsv.replace(/\r/g, '').split('\n'), keys = head.split('\t');
  const at = keys.indexOf('TEAM'), row = rows.map((l) => l.split('\t')).find((r) => r[at] === c.name && r[at - 1] === c.code);
  const men = row ? keys.map((k, i) => [k, row[i]]).filter(([k, v]) => /^#\d+$/.test(k) && v).map(([k, v]) => [+k.slice(1), man(v)]) : [];
  const boss = row?.[keys.indexOf('MANAGER')];
  return say({ embeds: [{
    author: c.league ? { name: c.league } : undefined, title: c.name, url: `${ENGINE}#/registry/clubs/${c.code.toLowerCase()}-${c.id}`,
    color: /^#[0-9a-f]{6}$/i.test(c.home) ? parseInt(c.home.slice(1), 16) : 0x7fa8ff,
    thumbnail: { url: `${ENGINE}avium/badges/${encodeURIComponent(c.code)}.png` },
    fields: [
      ...field('OVR', Math.round(+c.ovr)), ...field('Formation', c.formation), ...field('Playstyle', c.style),
      ...field('Manager', boss && man(boss)), ...field('Location', c.location), ...field('Stadium', c.stadium),
      ...field('Starting XI', men.filter(([n]) => n <= 11).map(([, m]) => m).join('\n')), ...field('Bench', men.filter(([n]) => n > 11).map(([, m]) => m).join('\n')),
    ],
    footer: { text: 'Avium Football Engine' },
  }] });
}

/* ---------- Discord ---------- */

const LISTS = { article: articles, episode: episodes, club: clubs };

export async function answer(i) {
  if (i.type === 1) return { type: 1 };
  const command = i.data?.name, typed = String(i.data?.options?.find((o) => o.name === 'name')?.value ?? '');
  if (i.type === 4) {   // the list under a name as it is typed
    const rows = LISTS[command] ? await LISTS[command]().catch(() => []) : [];
    return { type: 8, data: { choices: search(rows, typed).filter((r) => r.id.length <= 100).map((r) => ({ name: cut(r.name, 100), value: r.id })) } };
  }
  if (i.type === 3) {   // Next Episode, shown only to whoever pressed it
    const all = await episodes(), e = all.find((x) => `episode:${x.id}` === i.data.custom_id);
    return e ? episodeCard(e, all, 64) : quiet('That episode is no longer on the Anthology.');
  }
  if (command === 'date') return dateCard(await source(SRC.clock, epochs));
  if (!LISTS[command]) return quiet('Unknown command.');
  const all = await LISTS[command]();
  // An episode asked for without a name is the first in the reading order.
  const hit = command === 'episode' && !typed ? all.find((e) => e.order === 0) : pick(all, typed);
  if (!hit) return quiet(`Nothing found for "${cut(typed, 80)}".`);
  if (command === 'article') return articleCard(hit);
  if (command === 'episode') return episodeCard(hit, all);
  return clubCard(hit, await source(SRC.sheet(hit.file), (t) => t));
}

const bytes = (hex) => Uint8Array.from(hex.match(/../g) || [], (h) => parseInt(h, 16));
/** Whether Discord itself sent this: every request is signed, and Discord checks that a forged one is refused. */
async function signed(req, body, key) {
  const sig = req.headers.get('x-signature-ed25519'), time = req.headers.get('x-signature-timestamp');
  if (!/^[0-9a-f]{128}$/i.test(sig || '') || !time || !/^[0-9a-f]{64}$/i.test(key || '')) return false;
  const k = await crypto.subtle.importKey('raw', bytes(key), { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'Ed25519' }, k, bytes(sig), new TextEncoder().encode(time + body));
}

export default {
  async fetch(req, env) {
    if (req.method !== 'POST') return new Response("Avium's Discord bot.");
    const body = await req.text();
    if (!await signed(req, body, env.PUBLIC_KEY)) return new Response('Bad signature', { status: 401 });
    try { return Response.json(await answer(JSON.parse(body))); }
    catch (e) { console.error(e); return Response.json(quiet('That could not be read just now. Try again in a minute.')); }
  },
};
