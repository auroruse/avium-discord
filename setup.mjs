// Sets the bot up from its token alone: reads the application's id and key, gives it its picture and banner, deploys the worker, registers the commands,
// tells Discord where the worker is, and opens the page that adds the bot to a server. Safe to run again at any time.
// The token is used here and kept nowhere.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import commands from './commands.mjs';

process.chdir(import.meta.dirname);
const stop = (m) => { console.error(`\n${m}`); process.exit(1); };
process.stdout.write('Paste the bot token, then press Return (it stays hidden): ');
const token = execFileSync('/bin/bash', ['-c', 'read -rs t; printf %s "$t"'], { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8' }).trim();
console.log();
if (!token) stop('No token was pasted.');

async function discord(method, path, body) {
  const r = await fetch(`https://discord.com/api/v10${path}`, { method, body: body && JSON.stringify(body),
    headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (https://discord.com, 1)' } });
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`Discord ${r.status}: ${text.slice(0, 400)}`), { status: r.status });
  return JSON.parse(text);
}

let app;
try { app = await discord('GET', '/applications/@me'); }
catch (e) { stop(e.status === 401 ? 'Discord does not accept that token. Press Reset Token on the Bot page and paste the new one.' : e.message); }
console.log(`Application: ${app.name}`);

// Its picture and its banner. Discord limits how often these can change, so a refusal is said and passed over.
const art = (file) => `data:image/png;base64,${fs.readFileSync(file, 'base64')}`;
for (const [what, path, body] of [
  ['Icon', '/applications/@me', { icon: art('little-bird.png') }],
  ['Profile picture and banner', '/users/@me', { avatar: art('little-bird.png'), banner: art('little-bird-banner.png') }],
]) await discord('PATCH', path, body).then(() => console.log(`${what}: set`), (e) => console.log(`${what} not set: ${e.message}`));

const toml = fs.readFileSync('wrangler.toml', 'utf8'), filled = toml.replace(/^PUBLIC_KEY = ".*"$/m, `PUBLIC_KEY = "${app.verify_key}"`);
if (!filled.includes(app.verify_key)) stop('wrangler.toml has no PUBLIC_KEY line.');
if (filled !== toml) { fs.writeFileSync('wrangler.toml.tmp', filled); fs.renameSync('wrangler.toml.tmp', 'wrangler.toml'); }

console.log('Deploying to Cloudflare...');
const d = spawnSync('npx', ['--yes', 'wrangler', 'deploy'], { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8' });
const url = d.stdout?.match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0];
if (d.status !== 0 || !url) stop(`${d.stdout || ''}\nThe deploy did not go through. If it asks you to log in, run: npx wrangler login`);
console.log(`Deployed: ${url}`);

await discord('PUT', `/applications/${app.id}/commands`, commands).catch((e) => stop(e.message));
console.log(`Commands: ${commands.map((c) => `/${c.name}`).join(' ')}`);

// Discord tries the address before it takes it, and a new one can need a moment to answer.
for (let i = 1; ; i++) {
  try { await discord('PATCH', '/applications/@me', { interactions_endpoint_url: url }); break; }
  catch (e) { if (i === 6) stop(e.message); await new Promise((r) => setTimeout(r, 5000)); }
}
console.log('Discord is pointed at it.');

const invite = `https://discord.com/oauth2/authorize?client_id=${app.id}&scope=bot+applications.commands&permissions=0`;
console.log(`\nLast step, add it to the server: ${invite}`);
spawnSync('open', [invite]);
