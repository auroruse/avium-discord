// The bot's commands as Discord lists them. After a change here, run setup.mjs again.
const name = (description, required = true) => [{ type: 3, name: 'name', description, required, autocomplete: true }];
export default [
  { name: 'article', description: 'Look up an article on the Talopedia', options: name('Article') },
  { name: 'episode', description: 'Look up an episode on the Avium Anthology', options: name('Episode (leave out for the first in the reading order)', false) },
  { name: 'date', description: 'The current date in Avium' },
  { name: 'club', description: "A club's squad and ratings", options: name('Club') },
];
