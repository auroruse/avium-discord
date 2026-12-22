// Little Bird, Avium's Discord bot: four commands answered from what the sites already publish. Nothing is stored here and
// nothing has to stay running: Discord sends each command to this Cloudflare Worker as a request, and the answer is the
// message.
//
//   /article   a page of the Talopedia          (its articles.json)
//   /episode   an episode of the Anthology      (its episodes.json), with a button to the next in the reading order
//   /date      the date in Avium now            (the Atlas's clock, src/ictime.ts on main) and what else fell on that day
//   /club      a club: its lineup, its bench and its last season, as pictures drawn when it changes (draw/, clubs.json)
//
// The command list is commands.mjs; setup.mjs registers it, deploys this and points Discord at it.
const PAGES = 'https://auroruse.github.io', RAW = 'https://raw.githubusercontent.com/auroruse';
const TALOPEDIA = `${PAGES}/the-talopedia/`, ANTHOLOGY = `${PAGES}/avium-anthology/`, ENGINE = `${PAGES}/avium-football-engine/`, DRAWN = `${PAGES}/avium-discord/`;
const SRC = {
  articles: `${TALOPEDIA}articles.json`,
  days: `${TALOPEDIA}on-this-day.json`,
  episodes: `${ANTHOLOGY}episodes.json`,
  clock: `${RAW}/avium-atlas/main/src/ictime.ts`,
  clubs: `${DRAWN}clubs.json`,
  pictures: `${DRAWN}pictures.json`,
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

// The colleges, whose ratings the app hides, and Arterra's clubs are never in clubs.json (draw/draw.mjs).
const clubs = () => source(SRC.clubs, (t) => JSON.parse(t).map((c) => ({ ...c, find: `${fold(c.name)} ${c.code.toLowerCase()}` })));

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
const safe = (s) => String(s).replace(/([\\*_`~|])/g, '\\$1');   // text that must not turn into Discord's markup
const field = (name, value, inline = true) => (value ? [{ name, value: cut(String(value), 1024), inline }] : []);
const at = (path, base) => (path ? new URL(path, base).href : undefined);
const image = (path, base) => (path ? { url: at(path, base) } : undefined);
const say = (data) => ({ type: 4, data: { allowed_mentions: { parse: [] }, ...data } });
const quiet = (content) => say({ content, flags: 64 });   // seen only by whoever asked
const row = (...buttons) => ({ type: 1, components: buttons.filter(Boolean) });
const link = (label, url) => ({ type: 2, style: 5, label, url });

function articleCard(a, pictures) {
  const pic = pictures[a.slug], own = a.nations?.length === 1 && a.nations[0] === a.title;
  // A nation shows its flag and a logo is set small in the corner; a photograph goes large underneath.
  const corner = a.type === 'overview' && a.flag ? at(a.flag, TALOPEDIA) : pic?.kind === 'logo' ? at(pic.src, DRAWN) : null;
  const url = at(a.slug, TALOPEDIA), native = (a.native || []).map((n) => `-# ${safe(n)}`).join('\n');
  return say({ embeds: [{
    ...(a.nations && !own ? { author: { name: cut(a.nations.join(', '), 256), icon_url: at(a.flag, TALOPEDIA) } } : {}),
    title: cut(a.title, 256), url, description: [native, safe(a.summary || a.lede || '')].filter(Boolean).join('\n\n') || undefined, color: 0x6485d1,
    fields: (a.facts || []).flatMap((f) => field(f.label, f.lines.map(safe).join('\n'))),
    ...(corner ? { thumbnail: { url: corner } } : pic?.kind === 'dead' ? {} : { image: image(a.picture, TALOPEDIA) }),
    footer: { text: 'The Talopedia', icon_url: `${TALOPEDIA}apple-touch-icon.png` },
  }], components: [row(link('Read Article', url))] });
}

const TIER = { required: 'Required', recommended: 'Recommended', optional: 'Optional' }, PACE = 238;   // words read in a minute
// No cast: who is in an episode can give it away.
function episodeCard(e, all, flags) {
  const line = all.filter((x) => x.order != null), next = e.order != null && line.find((x) => x.order === e.order + 1), url = at(e.url, ANTHOLOGY);
  const minutes = Math.max(1, Math.round(e.words / PACE));
  return say({ flags, embeds: [{
    author: { name: cut([e.series, e.code].filter(Boolean).join(' '), 256), icon_url: at(e.flag, ANTHOLOGY) },
    title: cut(e.title, 256), url, description: e.lede ? `*${safe(e.lede)}*` : undefined, color: 0x7fa8ff,
    fields: [
      ...field('Set', e.set), ...field('Length', `${e.words.toLocaleString('en')} words\n${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`),
      ...field('Reading Order', e.order != null && `${e.order + 1} of ${line.length}\n${TIER[e.tier]}`),
    ],
    image: image(e.picture, ANTHOLOGY), footer: { text: `Written by ${e.writers.join(', ')}`, icon_url: `${ANTHOLOGY}avatar.png` },
  }], components: [row(link('Read Episode', url), next && { type: 2, style: 2, label: 'Next Episode', custom_id: `episode:${next.id}` })] });
}

/** The Atlas's clock table, read off its source: each row is where the calendar stood on a real date, and its pace. */
export const epochs = (ts) => {
  const rows = [...ts.matchAll(/\{\s*ooc:\s*'([^']+)',\s*ic:\s*'([^']+)',\s*daysPerYear:\s*([\d.]+)\s*\}/g)].map((m) => ({ ooc: Date.parse(m[1]), ic: Date.parse(m[2]), daysPerYear: +m[3] }));
  if (!rows.length || rows.some((r) => !(r.ooc && r.ic && r.daysPerYear))) throw new Error("the Atlas's clock could not be read");
  return rows;
};
/** The date in Avium at a real moment, and the real moments its next day and its next year begin. */
export function dateIn(rows, now) {
  const e = rows.filter((r) => r.ooc <= now).at(-1) || rows[0], pace = 365.2425 / e.daysPerYear;
  const date = new Date(e.ic + (now - e.ooc) * pace), real = (ic) => now + (ic - date) / pace;
  const y = date.getUTCFullYear(), tomorrow = Date.UTC(y, date.getUTCMonth(), date.getUTCDate() + 1);
  return { date, tomorrow: new Date(tomorrow), nextDay: real(tomorrow), nextYear: real(Date.UTC(y + 1, 0, 1)) };
}
const written = (d, more = {}) => d.toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', ...more });
const until = (ms) => `<t:${Math.round(ms / 1000)}:R>`;
/** As many lines as fit a field, whole. */
const listed = (rows, most) => { const out = []; for (const r of rows.slice(0, most)) if (out.join('\n').length + r.length < 1000) out.push(r); return out.join('\n'); };

export function dateCard(rows, days, all, now) {
  const { date, tomorrow, nextDay, nextYear } = dateIn(rows, now), key = date.toISOString().slice(5, 10), year = date.getUTCFullYear();
  const past = (x) => x.year < year, today = days[key] || { events: [], born: [] };
  // The newest events first when there are more than fit; then they stand in order.
  const events = today.events.filter(past).slice(-3), born = today.born.filter(past);
  const stories = all.flatMap((e) => e.days.filter((d) => d.slice(5) === key && +d.slice(0, 4) <= year).map((d) => ({ year: +d.slice(0, 4), e }))).sort((a, b) => a.year - b.year || a.e.posted.localeCompare(b.e.posted));
  const to = (a) => `[${safe(a.title)}](${at(a.slug, TALOPEDIA)})`;
  return say({ embeds: [{
    title: `${date.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long' })}, ${written(date, { year: 'numeric' })}`, color: 0x7fa8ff,
    thumbnail: { url: `${DRAWN}days/${key}.png` },
    fields: [
      ...field('Events', listed(events.map((x) => `**${x.year}** ${x.text.startsWith(x.title) ? to(x) + safe(x.text.slice(x.title.length)) : `${safe(x.text)} ${to(x)}`}`), 3), false),
      ...field('Born', listed(born.map((x) => `**${x.year}** ${to(x)}`), 5)),
      ...field('Stories', listed(stories.map(({ year: y, e }) => `**${y}** [${safe(e.title)}](${at(e.url, ANTHOLOGY)})`), 5)),
      ...field('Next', `${written(tomorrow)} ${until(nextDay)}\n${year + 1} ${until(nextYear)}`),
    ],
  }] });
}

/** A club's card is laid out in Discord's newer parts, not an embed: its two pictures each take the full width. */
export function clubCard(c) {
  const ground = [c.ground, c.place].filter(Boolean).join(', '), text = [`# ${safe(c.name)}`, c.league && safe(c.league), ground && `-# ${safe(ground)}`].filter(Boolean).join('\n');
  const says = { type: 10, content: text };
  return say({ flags: 1 << 15, components: [{ type: 17, accent_color: parseInt(c.home.slice(1), 16), components: [
    c.badge ? { type: 9, components: [says], accessory: { type: 11, media: { url: `${ENGINE}avium/badges/${encodeURIComponent(c.code)}.png` } } } : says,
    ...c.pictures.map((p, i) => ({ type: 12, items: [{ media: { url: at(p, DRAWN) }, description: `${c.name}: ${i ? 'Bench And Last Season' : 'Lineup'}` }] })),
    row(link('Open Club Page', `${ENGINE}#/registry/clubs/${c.code.toLowerCase()}-${c.id}`)),
  ] }] });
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
  if (command === 'date') {
    // The date stands without the day's events when a site cannot be read.
    const [rows, days, all] = await Promise.all([source(SRC.clock, epochs), source(SRC.days, JSON.parse).catch(() => ({})), episodes().catch(() => [])]);
    return dateCard(rows, days, all.filter((e) => e.days), Date.now());
  }
  if (!LISTS[command]) return quiet('Unknown command.');
  const all = await LISTS[command]();
  // An episode asked for without a name is the first in the reading order.
  const hit = command === 'episode' && !typed ? all.find((e) => e.order === 0) : pick(all, typed);
  if (!hit) return quiet(`Nothing found for "${cut(typed, 80)}".`);
  if (command === 'article') return articleCard(hit, await source(SRC.pictures, JSON.parse).catch(() => ({})));
  if (command === 'episode') return episodeCard(hit, all);
  return clubCard(hit);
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
