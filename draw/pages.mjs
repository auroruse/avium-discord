// The pictures the bot's cards use, as web pages for a browser to photograph (draw.mjs): a club's lineup, its bench and
// last season, and a day's calendar leaf. Each returns { html, width, height }.
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const light = (h) => { const [r, g, b] = rgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
const inkOn = (h) => (light(h) < 0.6 ? '#fff' : '#14183f');
export const ordinal = (n) => `${n}${n % 100 >= 10 && n % 100 <= 20 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

const head = (fonts) => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:NM;src:url(${fonts}/NeueMontreal-Medium.otf);font-weight:500}@font-face{font-family:NM;src:url(${fonts}/NeueMontreal-Bold.otf);font-weight:700}
*{box-sizing:border-box;margin:0}body{font-family:NM,"Noto Sans",sans-serif;color:#fff;overflow:hidden}i{font-style:normal}`;
const nationImg = (src) => (src ? `<img src="${esc(src)}">` : '');

// Where each position stands, the side attacking to the right.
const X = { GK: 112, LB: 320, CB: 290, RB: 320, LWB: 360, RWB: 360, DM: 480, LM: 640, CM: 600, RM: 640, AM: 820, LW: 930, ST: 1040, RW: 930 };
const LINES = [['GK'], ['LB', 'CB', 'RB', 'LWB', 'RWB'], ['DM'], ['LM', 'CM', 'RM'], ['AM'], ['LW', 'ST', 'RW']];
const PITCH = 780;
export function places(slots) {
  const out = [];
  for (const line of LINES) {
    // Left to right across the pitch, whatever order the formation lists them in.
    const side = (p) => (p[0] === 'L' ? 0 : p[0] === 'R' ? 2 : 1);
    const men = slots.map((p, i) => ({ p, i })).filter((m) => line.includes(m.p)).sort((a, b) => side(a.p) - side(b.p) || a.i - b.i), n = men.length;
    if (!n) continue;
    const wide = men.some((m) => /^[LR]/.test(m.p)), span = { 1: 0, 2: wide ? 560 : 270, 3: wide ? 540 : 400, 4: 560, 5: 590 }[n] ?? 610;
    men.forEach((m, k) => {
      // Five at the back stand in a shallow arc, so the middle man's name clears the keeper's.
      const arc = n === 5 && m.p === 'CB' ? (k === 2 ? 35 : -15) : 0;
      out[m.i] = [X[m.p] + arc, PITCH / 2 - 14 + (k - (n - 1) / 2) * (span / Math.max(1, n - 1))];
    });
  }
  return out;
}
const fit = (name) => (name.length <= 10 ? 29 : Math.max(17, Math.floor(29 * 10.4 / name.length)));

export function lineup(c, fonts) {
  const at = places(c.slots), ink = inkOn(c.home);
  const men = c.men.slice(0, 11).map((m, i) => (m && at[i] ? `<div class="m" style="left:${at[i][0]}px;top:${at[i][1]}px"><div class="d">${m.ovr}${nationImg(m.nation)}</div><div class="n" style="font-size:${fit(m.name)}px">${esc(m.name)}</div></div>` : '')).join('');
  const cell = (k, v) => `<div><i>${k}</i><b>${esc(v || '–')}</b></div>`;
  return { width: 1200, height: 890, html: `${head(fonts)}
body{width:1200px;height:890px;background:#1b1e3f}
.hd{height:110px;display:grid;grid-template-columns:150px 210px 1fr 1fr;gap:0 20px;padding:18px 34px 0}.hd i{display:block;font-size:21px;color:#9aa3d8}.hd b{font-size:36px;white-space:nowrap}
.p{position:relative;width:1200px;height:${PITCH}px;background:${c.home};overflow:hidden}
.g{position:absolute;inset:0;background:linear-gradient(90deg,rgba(10,12,34,.62),rgba(10,12,34,.4)),repeating-linear-gradient(90deg,rgba(255,255,255,.045) 0 100px,transparent 100px 200px)}
svg{position:absolute;inset:0}.b{position:absolute;left:600px;top:390px;width:330px;height:330px;transform:translate(-50%,-50%);object-fit:contain;opacity:.1}
.m{position:absolute;transform:translate(-50%,-44px);text-align:center;width:260px}
.d{position:relative;width:88px;height:88px;border-radius:50%;margin:0 auto;background:${c.home};color:${ink};border:4px solid #fff;font-size:42px;font-weight:700;line-height:82px;box-shadow:0 6px 18px rgba(0,0,0,.35)}
.d img{position:absolute;right:-20px;bottom:-10px;height:44px;width:44px;object-fit:contain;filter:drop-shadow(0 2px 4px rgba(0,0,0,.6))}
.n{margin-top:8px;font-weight:700;white-space:nowrap;letter-spacing:.3px;text-shadow:0 2px 6px rgba(0,0,0,.7)}</style>
<div class="hd">${cell('Rating', c.ovr)}${cell('Formation', c.formation)}${cell('Playstyle', c.style)}${cell('Manager', c.manager)}</div>
<div class="p"><div class="g"></div><svg viewBox="0 0 1200 780" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="3"><rect x="24" y="24" width="1152" height="732"/><path d="M600 24V756"/><circle cx="600" cy="390" r="112"/><rect x="24" y="190" width="170" height="400"/><rect x="24" y="292" width="62" height="196"/><rect x="1006" y="190" width="170" height="400"/><rect x="1114" y="292" width="62" height="196"/></svg>${c.badge ? `<img class="b" src="${esc(c.badge)}">` : ''}${men}</div>
<script>for (const b of document.querySelectorAll('.hd b')) { let s = 36; while (b.scrollWidth > b.parentElement.clientWidth && s > 20) b.style.fontSize = --s + 'px'; }</script>` };
}

/** The bench and last season; null when the club has neither. */
export function sheet(c, fonts) {
  const bench = c.men.slice(11).filter(Boolean), s = c.last;
  if (!bench.length && !s) return null;
  const rows = Math.ceil(bench.length / 4);
  const benchH = bench.length ? 48 + rows * 66 + (rows - 1) * 20 : 0, lastH = s ? 48 + 104 + (s.scorer ? 12 + 66 : 0) : 0;
  const height = 30 + benchH + (benchH && lastH ? 38 : 0) + lastH + 32;
  const tile = (k, v) => `<div class="t"><b>${v}</b><i>${k}</i></div>`;
  return { width: 1200, height, html: `${head(fonts)}
body{width:1200px;height:${height}px;background:#1b1e3f;padding:30px 34px}
h2{font-size:30px;line-height:30px;height:30px;margin-bottom:18px;display:flex;justify-content:space-between;align-items:baseline}h2 span{color:#9aa3d8;font-size:24px;font-weight:500}
.bn{display:grid;grid-template-columns:repeat(4,1fr);gap:20px 14px}.bn+h2{margin-top:38px}.m{display:flex;gap:14px;align-items:center;height:66px;min-width:0}
.d{width:66px;height:66px;flex:none;border-radius:50%;background:${c.home};color:${inkOn(c.home)};border:3px solid #fff;font-size:31px;font-weight:700;text-align:center;line-height:61px}
.m b{display:block;white-space:nowrap}.m img{height:32px;width:32px;object-fit:contain;object-position:left;margin-top:3px;display:block}
.ts{display:grid;grid-template-columns:repeat(6,1fr);gap:12px}.t{background:#282c58;border-radius:12px;height:104px;padding-top:14px;text-align:center}.t b{display:block;font-size:50px;line-height:52px}.t i{font-size:21px;color:#9aa3d8}
.sc{margin-top:12px;height:66px;background:#282c58;border-radius:12px;padding:0 26px;font-size:27px;display:flex;justify-content:space-between;align-items:center;font-weight:700}.sc i{color:#9aa3d8;font-weight:500}</style>
${bench.length ? `<h2>Bench</h2><div class="bn">${bench.map((m) => `<div class="m"><div class="d">${m.ovr}</div><div><b style="font-size:${m.name.length <= 13 ? 23 : Math.max(15, Math.floor(23 * 13 / m.name.length))}px">${esc(m.name)}</b>${nationImg(m.nation)}</div></div>`).join('')}</div>` : ''}
${s ? `<h2>Last Season<span>${esc(s.league)}, ${s.season}</span></h2><div class="ts">${tile('Finish', ordinal(s.pos))}${tile('Won', s.w)}${tile('Drawn', s.d)}${tile('Lost', s.l)}${tile('Goals For', s.gf)}${tile('Goals Against', s.ga)}</div>${s.scorer ? `<div class="sc"><i>Top Scorer</i><span>${esc(s.scorer.name)}</span><span>${s.scorer.goals} ${s.scorer.goals === 1 ? 'goal' : 'goals'}</span></div>` : ''}` : ''}` };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function leaf(month, day, fonts) {
  return { width: 320, height: 320, html: `${head(fonts)}
body{width:320px;height:320px;text-align:center}.l{position:absolute;left:16px;top:24px;width:288px;height:284px;border-radius:30px;background:#dbe8ff;overflow:hidden}
.h{background:#7fa8ff;color:#1e2152;height:88px;font-size:${month === 9 ? 38 : 41}px;font-weight:700;line-height:104px;letter-spacing:2.5px}.d{font-size:182px;font-weight:700;color:#1e2152;line-height:196px}
.r{position:absolute;top:6px;width:18px;height:38px;border-radius:9px;background:#1e2152;border:4px solid #dbe8ff}</style>
<div class="l"><div class="h">${MONTHS[month - 1].toUpperCase()}</div><div class="d">${day}</div></div><div class="r" style="left:80px"></div><div class="r" style="left:222px"></div>` };
}
