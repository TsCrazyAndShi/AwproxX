'use strict';
/** The Soundboard's sounds and pictures (public/sounds, public/img/sounds), made by scripts/build-sounds.js, and the search. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const pub = (...p) => path.join(__dirname, '..', 'public', ...p);
const load = (file) => import(pathToFileURL(pub('js', 'sound', file)).href);
const head = (file, n) => { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, 0); return b; } finally { fs.closeSync(fd); } };
/** Every file under a folder, as addresses with "/". */
const files = (dir, at = '') => fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, `${at}${e.name}/`) : [`${at}${e.name}`]));

test('every sound of the list is there, is a real sound, and has a picture and a name of its own', async () => {
  const { SOUNDS, KINDS, GROUPS } = await load('list.js');
  assert.ok(SOUNDS.length >= 1240, `${SOUNDS.length} sounds`);
  assert.deepEqual(files(pub('sounds')).filter((f) => f !== 'CREDITS.txt').sort(), SOUNDS.map(([id]) => id).sort(), 'the list and the folder agree');
  const hidden = spawnSync('git', ['check-ignore', '--no-index', '--stdin'], { cwd: pub('sounds'), input: SOUNDS.map(([id]) => id).join('\n'), encoding: 'utf8' }).stdout;
  assert.ok(!hidden, `.gitignore keeps these out of every commit:\n${hidden}`);
  for (const [id] of SOUNDS) {
    const b = head(pub('sounds', id), 12);
    const real = id.endsWith('.wav') ? b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE' : b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
    assert.ok(real, `${id} is no ${path.extname(id)} file`);
  }
  assert.deepEqual(files(pub('img', 'sounds')).filter((f) => f !== 'LICENSE.txt').sort(), [...new Set(KINDS.map(([p]) => `${p}.webp`))].sort(), 'the pictures in use, and no others');
  for (const [p] of KINDS) assert.equal(head(pub('img', 'sounds', `${p}.webp`), 12).toString('latin1', 8, 12), 'WEBP', p);
  assert.equal(new Set(SOUNDS.map(([, name]) => name.toLowerCase())).size, SOUNDS.length, 'no two have the same name');
  const groups = GROUPS.map(([id]) => id);
  assert.deepEqual([...new Set(SOUNDS.map(([, , kind]) => KINDS[kind][1]))].sort(), [...groups].sort(), 'every group has sounds, and every sound a group');
});

test('who made the sounds and pictures is said next to them', () => {
  const credits = fs.readFileSync(pub('sounds', 'CREDITS.txt'), 'utf8');
  for (const file of fs.readdirSync(pub('sounds')).filter((f) => f.endsWith('.mp3'))) assert.match(credits, new RegExp(`^${file.replace('.', '\\.')} .*https://freesound\\.org/people/`, 'm'), file);
  for (const who of ['Kenney', 'OpenGameArt', 'Freesound', 'Wyzowl', 'game-sound-effects', 'sfx-brain-kit', 'publicdomain/zero/1.0']) assert.ok(credits.includes(who), who);
  assert.match(fs.readFileSync(pub('img', 'sounds', 'LICENSE.txt'), 'utf8'), /MIT License[^]*Microsoft Corporation[^]*WITHOUT WARRANTY OF ANY KIND/);
});

test('search finds a sound by its name, by another word for it and by its group; whole words first', async () => {
  const { LIBRARY, search } = await load('library.js');
  const names = (...a) => search(...a).map((s) => s.name);
  assert.equal(search('').length, LIBRARY.length, 'nothing typed: every sound');
  assert.equal(names('')[0], 'Applause');
  assert.deepEqual(names('dog').slice(0, 2), ['Dog', 'Dog 2']);
  assert.ok(names('bark').includes('Dog'), 'by another word');
  assert.deepEqual(names('  HORN   car '), ['Car horn'], 'any case, order and spacing');
  assert.match(names('car')[0], /^Car /);
  assert.ok(names('car').some((n) => n.startsWith('Card')), 'then words that begin with it');
  assert.equal(names('tada')[0], 'Ta-da');
  assert.equal(names('ta-da')[0], 'Ta-da');
  assert.ok(names('footsteps').includes('Footstep wood') && names('explosions').includes('Explosion') && names('whooshes').includes('Whoosh') && names('horses').includes('Horse'), 'more than one of them');
  for (const [one, many] of [['vehicle', 'vehicles'], ['glass', 'glasses'], ['shoe', 'shoes'], ['bubble', 'bubbles'], ['horse', 'horses'], ['footstep', 'footsteps'], ['puppy', 'puppies'], ['battery', 'batteries']]) {
    assert.ok(names(one).length && names(many).length, `${one} and ${many}`);
    assert.deepEqual(names(many).filter((n) => !names(one).includes(n)), [], `all ${many} are also found as ${one}`);
  }
  assert.deepEqual(names('horses').filter((n) => /horn/i.test(n)), [], 'but nothing that only looks like it');
  assert.ok(names('animal').includes('Frog'), 'by its group');
  assert.deepEqual(names('dog zzzz'), [], 'every word counts');
  assert.deepEqual([names('zzzz'), names('zzzz', 'animals')], [[], []]);
  assert.ok(search('', 'animals').every((s) => s.group === 'animals') && names('', 'animals').length > 20);
  assert.deepEqual(names('dog', 'music'), [], 'only in the group that is open');
  const own = [{ id: 'own_1', name: 'Dog of mine', group: 'own', picture: '', words: '' }];
  assert.deepEqual([names('', '', own)[0], names('dog', '', own)[0], names('', 'own', own), names('cat', 'own', own)], ['Dog of mine', 'Dog of mine', ['Dog of mine'], []], 'your own come first');
});
