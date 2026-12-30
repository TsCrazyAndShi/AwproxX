/* Every staff command of the server (/api/admin/...), for the API keys page: [method, address, lowest rank, what it does, example].
 * An example object is the JSON to send, an example text the file to send. test/api-keys.test.js compares this list with the
 * server's own commands and tries each one with every rank. */
export const COMMANDS = [
  ['People', [
    ['GET', '/users?q=', 'admin', 'Find people by username or email. The other commands need the id from here. Without q: the 50 newest. staff=1: only staff.'],
    ['POST', '/users/:id/ban', 'admin', 'Suspend someone for 1 to 8760 hours.', { hours: 24, reason: 'Spamming' }],
    ['DELETE', '/users/:id/ban', 'admin', 'End a suspension.'],
    ['POST', '/users/:id/kick', 'admin', 'Sign someone out on every device.'],
    ['POST', '/users/:id/warn', 'admin', 'Send someone a warning they must read.', { text: 'Please stop spamming.' }],
    ['POST', '/users/:id/mute', 'admin', 'Mute someone in Messenger for 1 to 43200 minutes.', { minutes: 60 }],
    ['DELETE', '/users/:id/mute', 'admin', 'End a mute.'],
    ['GET', '/users/:id/notes', 'admin', 'Read the private staff notes about someone.'],
    ['POST', '/users/:id/notes', 'admin', 'Write a private staff note about someone.', { text: 'Warned twice this week.' }],
    ['DELETE', '/notes/:id', 'admin', 'Delete a staff note: your own, or any as Co-owner.'],
    ['PUT', '/users/:id/role', 'coowner', 'Change the role of someone: user, admin or coowner, always below your own.', { role: 'admin' }],
    ['PUT', '/users/:id/tags', 'coowner', 'Set the name tags of someone: up to 3 ids from GET /tags. An empty list takes them off.', { tags: [] }],
    ['POST', '/users/:id/reset-link', 'coowner', 'Make a password reset link that works once.'],
  ]],
  ['Chat reports', [
    ['GET', '/reports?status=open', 'admin', 'List the chat reports that are open or resolved.'],
    ['POST', '/reports/:id/resolve', 'admin', 'Close a report. action: none, delete_message or ban_24h.', { action: 'none', resolution: 'Dismissed' }],
  ]],
  ['Updates and home messages', [
    ['GET', '/updates', 'admin', 'List the update log.'],
    ['POST', '/updates', 'admin', 'Post an update. kind: feature, improvement, fix, security or notice.', { title: 'Faster pages', body: 'Pages open faster now.', kind: 'improvement', version: '', pinned: false }],
    ['PATCH', '/updates/:id', 'admin', 'Change an update: your own, or any as Co-owner. Send only what changes.', { pinned: true }],
    ['DELETE', '/updates/:id', 'admin', 'Delete an update: your own, or any as Co-owner.'],
    ['GET', '/messages', 'admin', 'List the messages on the home screen.'],
    ['POST', '/messages', 'admin', 'Post a message to the home screen, up to 280 characters.', { text: 'Welcome back!' }],
    ['POST', '/messages/photo?text=', 'admin', 'Post a photo to the home screen: PNG, JPEG, WebP or GIF, up to 4 MB. text is the caption. Phones hide the place in their photos: Run takes it out, a script has to do that itself.', 'photo.png'],
    ['PATCH', '/messages/:id', 'admin', 'Change the text of a message: your own, or of someone ranked below you.', { text: 'Welcome back, everyone!' }],
    ['DELETE', '/messages/:id', 'admin', 'Delete a message: your own, or of someone ranked below you.'],
  ]],
  ['Live events', [
    ['GET', '/effects', 'admin', 'List every effect, your limits, and what is running now.'],
    ['POST', '/effects', 'admin', 'Start an effect on every open page. target: a username, for one person. text: for shout and emoji.', { type: 'confetti', seconds: 10 }],
    ['DELETE', '/effects', 'admin', 'Stop every effect you may stop.'],
    ['DELETE', '/effects/:id', 'admin', 'Stop one effect.'],
    ['POST', '/announce', 'admin', 'Show a banner on every open page for 1 to 60 minutes. tone: info, warn or party.', { text: 'Hello everyone!', tone: 'info', minutes: 10 }],
    ['DELETE', '/announce', 'admin', 'Take the banner down.'],
  ]],
  ['Server and audit log', [
    ['GET', '/overview', 'admin', 'Accounts, guests, open reports, who is online, and the rank you have.'],
    ['GET', '/audit?limit=20', 'admin', 'Who did what, newest first. Admins see only what they did. action=user.kick: only that action. before=<createdAt>: older ones.'],
    ['GET', '/audit.csv', 'owner', 'The audit log as a CSV file, up to 5000 entries.'],
    ['GET', '/server', 'owner', 'How the server runs: features, versions and counts.'],
    ['GET', '/site', 'owner', 'Which parts of the site are on.'],
    ['PUT', '/site', 'owner', 'Switch parts with true or false: signups, guests, ai, messages, effects, maintenance. maintenanceText is what visitors read then.', { maintenanceText: 'Back at 8 pm.' }],
  ]],
  ['Tags and keys', [
    ['GET', '/tags', 'coowner', 'List the name tags with their ids and colours.'],
    ['POST', '/tags', 'owner', 'Make a name tag, up to 16 characters. color: red, orange, yellow, green, blue, purple, pink or gray.', { name: 'VIP', color: 'blue' }],
    ['PUT', '/tags/:id', 'owner', 'Change a name tag, for everyone who has it.', { name: 'VIP', color: 'purple' }],
    ['DELETE', '/tags/:id', 'owner', 'Delete a name tag. It comes off everyone who has it.'],
    ['GET', '/keys', 'owner', 'List the API keys, without the keys themselves.'],
    ['POST', '/keys', 'owner', 'Make an API key. The answer shows it this once. role: admin or coowner.', { name: 'Discord bot', role: 'admin' }],
    ['DELETE', '/keys/:id', 'owner', 'Switch an API key off, at once and for good.'],
  ]],
  ['Server setup', [
    ['GET', '/system/settings', 'owner', 'The settings of .env and what is wrong with them. Secrets only say whether they are set.'],
    ['GET', '/system/packages?newer=1', 'owner', 'The npm packages the server runs on, with npm\'s newest version of each.'],
    ['GET', '/system/packages/audit', 'owner', 'Known security problems of every installed package.'],
    ['POST', '/system/packages/about', 'owner', 'What npm says about a package.', { name: 'express' }],
    ['POST', '/system/database', 'owner', 'Try the database: read, write and take it back.', {}],
  ]],
];

export const LANGUAGES = { js: 'JavaScript', powershell: 'PowerShell (Windows)', curl: 'curl (Mac, Linux)' };

/** JSON in plain ASCII: a shell or a script file may read any other character its own way. */
const ascii = (body) => JSON.stringify(body).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

const WRITE = {
  js({ url, method, type, file, body }) {
    return `// Node 18 or newer, in an async function or a .mjs file
const answer = await fetch(${JSON.stringify(url)}, {
  method: '${method}',
  headers: { 'x-admin-key': 'YOUR_KEY'${type ? `, 'content-type': '${type}'` : ''} },${type ? `\n  body: ${file ? `await (await import('node:fs/promises')).readFile(${JSON.stringify(file)})` : `JSON.stringify(${JSON.stringify(body)})`},` : ''}
});
console.log(answer.status, await answer.text());`;
  },
  powershell({ url, method, type, file, body }) {
    const q = (text) => `'${text.replaceAll("'", "''")}'`;
    return `$request = @{
  Uri = ${q(url)}
  Method = '${method}'
  Headers = @{ 'x-admin-key' = 'YOUR_KEY' }${type ? `\n  ContentType = '${type}'\n  ${file ? `InFile = ${q(file)}` : `Body = ${q(ascii(body))}`}` : ''}
}
Invoke-RestMethod @request${url.endsWith('.csv') ? '' : ' | ConvertTo-Json -Depth 8'}`;
  },
  curl({ url, method, type, file, body }) {
    const q = (text) => `'${text.replaceAll("'", "'\\''")}'`;
    return `curl -g -X ${method} ${q(url)} \\
  -H 'x-admin-key: YOUR_KEY'${type ? ` \\\n  -H 'content-type: ${type}' \\\n  ${file ? `--data-binary ${q(`@${file}`)}` : `--data-raw ${q(ascii(body))}`}` : ''}`;
  },
};

/** A command as code to copy. YOUR_KEY stands for the key: a real one is never put into an example. */
export function example(language, { base, method, path, body }) {
  const file = typeof body === 'string' ? body : '';
  const type = body === undefined ? '' : file ? 'image/png' : 'application/json';
  return WRITE[language]({ url: new URL(`/api/admin${path}`, base).href, method, type, file, body });
}
