'use strict';
/**
 * The npm packages this server runs on: which are installed, which have a newer version, and known security problems.
 * It reads files and asks npm's registry. It never runs npm or a shell, so nothing a visitor sends can become a command;
 * packages are only changed in the server's own terminal (`npm run cli`, scripts/cli.js).
 */
const fs = require('node:fs');
const path = require('node:path');

const REGISTRY = 'https://registry.npmjs.org';
const NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]{0,213}$/;
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

async function ask(address, options = {}) {
  const res = await fetch(REGISTRY + address, { ...options, headers: { accept: 'application/vnd.npm.install-v1+json, application/json', ...options.headers }, signal: AbortSignal.timeout(10_000) }).catch((err) => { throw new Error(`npm's registry could not be reached (${err.cause?.code || err.message}).`); });
  if (res.status === 404) throw new Error('There is no such package.');
  if (!res.ok) throw new Error(`npm's registry answered ${res.status}.`);
  return res.json();
}

/** [{ name, wanted, version }] of the packages AWprox asks for; `version` is empty when one is missing. */
function installed(root) {
  const own = json(path.join(root, 'package.json'));
  return Object.entries({ ...own.dependencies, ...own.devDependencies }).map(([name, wanted]) => {
    let version = '';
    try { ({ version } = json(path.join(root, 'node_modules', name, 'package.json'))); } catch { /* not installed (development packages on a live server) */ }
    return { name, wanted, version, dev: !own.dependencies?.[name] };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** The same with `latest`, npm's newest version of each. */
async function newer(root) {
  const list = installed(root);
  const queue = [...list];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) p.latest = (await ask(`/${p.name.replace('/', '%2F')}`))['dist-tags']?.latest || '';
  }));
  return list;
}

async function about(name) {
  if (typeof name !== 'string' || !NAME.test(name)) throw new Error('That is not the name of a package.');
  const p = await ask(`/${name.replace('/', '%2F')}/latest`, { headers: { accept: 'application/json' } });
  return { name: p.name, version: p.version, description: String(p.description || '').slice(0, 300), license: String(p.license?.type || p.license || ''), node: String(p.engines?.node || ''), size: Number(p.dist?.unpackedSize) || 0 };
}

/** Known security problems of everything that is installed, as `npm audit` reports them: npm's registry is told names and versions. */
async function audit(root) {
  const asked = {};
  for (const [place, p] of Object.entries(json(path.join(root, 'package-lock.json')).packages || {})) {
    const name = place.split('node_modules/').pop();
    if (place && !p.link && p.version) (asked[name] ||= new Set()).add(p.version);
  }
  const found = await ask('/-/npm/v1/security/advisories/bulk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(Object.entries(asked).map(([n, v]) => [n, [...v]]))) });
  return { packages: Object.keys(asked).length, problems: Object.entries(found).flatMap(([name, list]) => list.map((a) => ({ name, severity: a.severity, title: a.title, affected: a.vulnerable_versions, url: a.url }))) };
}

module.exports = { installed, newer, about, audit, NAME };
