# Little Bird, Avium's Discord bot

`/article`, `/episode`, `/date` and `/club`, answered by a Cloudflare Worker (`worker.js`) from what the Talopedia, the
Anthology, the Atlas and the Football Engine already publish. It keeps no data of its own and no secrets.

- First setup, or after a change to `commands.mjs`: `node setup.mjs` (asks for the bot token, deploys, registers the commands).
- After a change to `worker.js` alone: `npx wrangler deploy`.
- `node test.mjs <articles.json> <episodes.json>` checks every card against Discord's limits. The two files are the sites' own
  (`/articles.json`, `/episodes.json`), and the other repositories are read from beside this one.

New-episode and new-article posts are not sent by the bot: each site's repository does that itself through a channel webhook
(`scripts/announce.mjs`).
