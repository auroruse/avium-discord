# Little Bird, Avium's Discord bot

`/article`, `/episode`, `/date` and `/club`, answered by a Cloudflare Worker (`worker.js`) from what the Talopedia, the
Anthology, the Atlas and the Football Engine already publish. The worker keeps no data of its own and no secrets.

- First setup, or after a change to `commands.mjs`: `node setup.mjs` (asks for the bot token, deploys, registers the commands).
- After a change to `worker.js` alone: `npx wrangler deploy`.

The pictures (club lineups, benches and last seasons, article logos, calendar leaves) are drawn by `draw/draw.mjs` in headless
Chrome. `.github/workflows/draw.yml` runs it every ten minutes, draws only what changed and serves it on this repository's GitHub
Pages, so a club can be some twenty minutes behind the Registry. `node draw/draw.mjs --only SPK` draws one club into `site/`.

`node test.mjs <articles.json> <on-this-day.json> <episodes.json> <site folder>` makes every card there is and checks each
against Discord's limits. The three files are the sites' own; the other repositories are read from beside this one.

New-episode and new-article posts are not sent by the bot: each site's repository does that itself through a channel webhook
(`scripts/announce.mjs`).
