'use strict';
/** Sounds in a real Chrome: the Soundboard with its search and your own sounds, Settings > Sound, and the proxy browser. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startTestServer } = require('./helpers');
const { chrome, sleep, chord, COMBO, panic, opener } = require('./panic-helpers');

const options = { skip: chrome ? false : 'no Chrome found', timeout: 90000 };
const ARGS = ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion', '--mute-audio'];

/** A WAV file: `seconds` of a quiet tone. */
function wav(seconds) {
  const n = Math.round(8000 * seconds);
  const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(20 * Math.sin(i / 3));
  return b;
}

/** In the page: notes every sound file that starts (its address, or "own", and its volume) and counts the tones. */
function listen() {
  window.__played = [];
  window.__tones = 0;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { window.__played.push([this.src.startsWith('blob:') ? 'own' : new URL(this.src).pathname, Math.round(this.volume * 100) / 100]); return play.call(this); };
  const osc = AudioContext.prototype.createOscillator;
  AudioContext.prototype.createOscillator = function () { window.__tones++; return osc.call(this); };
}

test('the Soundboard: search, groups, a picture on every sound, and your own', options, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ARGS });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const file = (name, body) => { const f = path.join(srv.dir, name); fs.writeFileSync(f, body); return f; };
  const page = await opener(browser, srv.base)('/os', panic(), { seedOs: true });
  await page.evaluateOnNewDocument(listen);
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000); // the whole OS loads again while other tests run

  const start = async () => {
    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForSelector('.os-dock');
    await page.mouse.click(640, 300);
    await page.evaluate(() => window.__os.desktop.launch('soundboard'));
    await page.waitForSelector('.snd-pad');
  };
  const names = () => page.$$eval('.snd-pad', (b) => b.map((e) => e.textContent));
  const count = () => page.$eval('.snd [role=status]', (e) => e.textContent);
  const find = async (text) => {
    await page.$eval('.snd input[type=search]', (e) => { e.value = ''; e.dispatchEvent(new Event('input')); });
    if (text) await page.type('.snd input[type=search]', text);
    await sleep(250);
  };
  const button = (label, root = '.snd') => page.evaluate((l, r) => [...document.querySelectorAll(`${r} button`)].find((b) => b.textContent === l).click(), label, root);
  const played = () => page.evaluate(() => window.__played.splice(0));
  const sounding = () => page.$$eval('audio', (a) => a.filter((x) => !x.paused).length);
  await start();

  await t.test('all of them, 120 at a time, each with its picture', async () => {
    assert.equal(await count(), '1,244 sounds');
    assert.equal((await names()).length, 120);
    assert.equal((await names())[0], 'Applause');
    assert.ok(await page.$eval('.snd-pad img', (i) => i.decode().then(() => i.naturalWidth > 0)), 'a picture shows');
    await button('Show more');
    assert.equal((await names()).length, 240);
    const refused = await page.evaluate(async () => {
      const [{ LIBRARY }, { OURS }] = await Promise.all([import('/js/sound/library.js'), import('/js/sound/player.js')]);
      return LIBRARY.filter((s) => !OURS.test(s.id)).map((s) => s.id);
    });
    assert.deepEqual(refused, [], 'the player knows the address of every one');
  });

  await t.test('the search and the groups narrow them down', async () => {
    await find('bark');
    assert.deepEqual(await names(), ['Dog', 'Dog 2', 'Dog 3', 'Dog 4', 'Dog 5']);
    assert.equal(await count(), '5 sounds');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Dog', 'Enter goes to the first one');
    await find('');
    await page.type('.snd input[type=search]', 'frog');
    await page.keyboard.press('Enter'); // at once, although the list waits for a pause in the typing
    await sleep(250);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Frog');
    await find('no such sound');
    await page.keyboard.press('Enter');
    assert.equal(await count(), 'No sounds found');
    await find('');
    await button('Animals');
    assert.ok((await names()).includes('Frog') && !(await names()).includes('Applause'));
    assert.deepEqual(await page.$$eval('.snd-groups [aria-pressed=true]', (b) => b.map((e) => e.textContent)), ['Animals']);
    await button('All');
  });

  await t.test('a click plays the sound at the volume of Settings; "Stop all", the panic key and closing the window silence it', async () => {
    await find('rain');
    await page.click('.snd-pad');
    await page.waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => a.currentTime > 0), { timeout: 5000 });
    assert.deepEqual(await played(), [['/sounds/lib/opengameart/rain-1.mp3', 0.6]]);
    await chord(page, COMBO);
    assert.equal(await sounding(), 0, 'nothing is heard behind the panic screen');
    await chord(page, COMBO);
    await page.waitForFunction(() => { window.__a = document.querySelector('.snd audio'); return !window.__a.paused; });
    await chord(page, COMBO);
    await button('Stop all');
    await sleep(300); // as a person: right after it was taken away Chrome still pauses it by itself
    await chord(page, COMBO);
    await sleep(100);
    assert.ok(await page.evaluate(() => window.__a.paused), 'what was stopped behind the screen does not come back with the page');
    await page.click('.snd-pad');
    await page.waitForFunction(() => document.querySelector('.snd audio')?.currentTime > 0);
    await button('Stop all');
    assert.equal(await sounding(), 0);
    await page.click('.snd-pad');
    await page.waitForFunction(() => { window.__a = document.querySelector('.snd audio'); return window.__a && !window.__a.paused; });
    await page.click('.wm-win .wm-btn.close');
    await page.waitForFunction(() => window.__a.paused && !document.querySelector('.snd'), { timeout: 3000 });
    await page.evaluate(() => window.__os.desktop.launch('soundboard'));
    await page.waitForSelector('.snd-pad');
    await played();
  });

  await t.test('a small screen leaves room for the sounds', async () => {
    await page.setViewport({ width: 740, height: 360 });
    await sleep(300);
    const seen = await page.evaluate(() => [document.querySelector('.snd-list').clientHeight, document.querySelector('.snd-tile').offsetHeight]);
    assert.ok(seen[0] > 1.5 * seen[1], `the list is ${seen[0]} px high, a sound ${seen[1]}`);
    await page.setViewport({ width: 1280, height: 800 });
  });

  await t.test('dialogs and messages show in a full-screen window too', async () => {
    const onTop = (sel) => page.waitForFunction((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(s); }, {}, sel);
    await (await page.waitForSelector('.wm-win.shown [aria-label="Full screen"]')).click();
    await page.waitForFunction(() => document.fullscreenElement);
    await button('Add your own');
    await onTop('.modal');
    await button('Cancel', '.modal');
    await page.evaluate(async () => { (await import('/js/core/ui.js')).toast('Hello'); });
    await onTop('.toast');
    await page.evaluate(() => document.exitFullscreen());
    await page.waitForFunction(() => !document.fullscreenElement);
    await page.evaluate(async () => { (await import('/js/core/ui.js')).toast('Hello again'); });
    assert.ok(await page.evaluate(() => document.querySelector('.toasts').parentNode === document.body), 'and then on the page again');
  });

  const add = async ({ sound, name, picture }) => {
    if (!(await page.$('.modal'))) { await button('Add your own'); await page.waitForFunction(() => document.querySelector('.modal')?.contains(document.activeElement)); } // it takes the focus a moment after it opens: what is typed at that moment is lost
    const [soundInput, pictureInput] = await page.$$('.modal input[type=file]');
    if (sound) await soundInput.uploadFile(sound);
    if (picture) await pictureInput.uploadFile(picture);
    if (name) await page.type('.modal input[type=text]', name);
    await button('Add', '.modal');
  };
  const problem = (text) => page.waitForFunction((s) => document.querySelector('.modal .error-text:not([hidden])')?.textContent.includes(s), { timeout: 5000 }, text);

  await t.test('your own sound: a file that is none, or too big, is refused with the reason', async () => {
    await add({});
    await problem('Choose a sound file');
    await add({ sound: file('notes.txt', 'just text') });
    await problem('cannot play');
    await add({ sound: file('long.wav', wav(1400)) });
    await problem('too big');
    await add({ sound: file('My horn.wav', wav(0.3)), picture: file('broken.png', 'no picture') });
    await problem('picture could not be read');
    await button('Cancel', '.modal');
    await page.waitForFunction(() => !document.querySelector('.modal'));
    // A browser that says nothing about the file: it is kept, and that does not take for ever.
    await page.evaluate(() => {
      const [address, later] = [URL.createObjectURL, setTimeout];
      window.__undo = () => { URL.createObjectURL = address; window.setTimeout = later; };
      URL.createObjectURL = () => address.call(URL, new MediaSource());
      window.setTimeout = (fn, ms, ...a) => later(fn, ms >= 3000 ? 50 : ms, ...a);
    });
    try {
      await add({ sound: file('My horn.wav', wav(0.3)) });
      await page.waitForSelector('.snd-del');
    } finally { await page.evaluate(() => window.__undo()); }
    await page.click('.snd-del');
    await page.waitForSelector('.modal');
    await button('Remove', '.modal');
    await page.waitForFunction(() => !document.querySelector('.snd-pad'));
  });

  await t.test('Cancel also stops an add that is under way', async () => {
    await button('Add your own');
    await (await page.$('.modal input[type=file]')).uploadFile(file('My horn.wav', wav(0.3)));
    const kept = await page.evaluate(async () => {
      for (const l of ['Add', 'Cancel']) [...document.querySelectorAll('.modal button')].find((b) => b.textContent === l).click();
      const { addOwn, ownSounds, removeOwn } = await import('/js/sound/player.js');
      await addOwn({ file: new File([await (await fetch('/sounds/crickets.mp3')).blob()], 'Later.mp3') }); // begun after that one, so it is there after it
      const own = await ownSounds();
      for (const s of own) await removeOwn(s.id);
      return own.map((s) => s.name);
    });
    assert.deepEqual(kept, ['Later']);
  });

  await t.test('your own sound comes with its picture, plays, is found, outlives a reload, and goes when you say so', async () => {
    await add({ sound: file('My horn.wav', wav(0.3)), name: '<b>Horn</b> of mine', picture: path.join(__dirname, '..', 'public', 'img', 'sounds', '1f436.webp') });
    await page.waitForFunction(() => !document.querySelector('.modal') && document.querySelectorAll('.snd-pad').length === 1);
    assert.deepEqual(await names(), ['<b>Horn</b> of mine'], 'under My sounds, and its name is only text');
    assert.ok(await page.$eval('.snd-pad img', (i) => i.decode().then(() => i.src.startsWith('blob:') && i.naturalWidth === 128)), 'its picture, made small');
    await page.click('.snd-pad');
    await page.waitForFunction(() => window.__played.length);
    assert.deepEqual(await played(), [['own', 0.6]]);
    await add({ sound: file('My horn.wav', wav(0.3)) });
    await page.waitForFunction(() => document.querySelectorAll('.snd-pad').length === 2);
    assert.equal((await names())[0], 'My horn', "without a name it gets the file's");
    assert.ok(await page.$eval('.snd-pad img', (i) => i.decode().then(() => i.naturalWidth > 0)), 'and a picture of ours');

    await start();
    await page.waitForSelector('.snd-del'); // your own come out of the browser's storage a moment after the others
    assert.deepEqual((await names()).slice(0, 3), ['My horn', '<b>Horn</b> of mine', 'Applause'], 'on top of all');
    await find('horn mine');
    assert.deepEqual(await names(), ['<b>Horn</b> of mine']);
    await page.click('.snd-del');
    await page.waitForSelector('.modal');
    await button('Cancel', '.modal');
    assert.equal((await names()).length, 1, 'it asks first');
    await page.click('.snd-del');
    await page.waitForSelector('.modal');
    await button('Remove', '.modal');
    await page.waitForFunction(() => !document.querySelector('.snd-pad'));
    await find('');
    await button('My sounds');
    assert.deepEqual(await names(), ['My horn']);
  });

  await t.test('erasing everything takes your own sounds along', async () => {
    const left = await page.evaluate(async () => {
      await (await import('/js/os/recovery.js')).eraseEverything();
      return (await indexedDB.databases()).map((d) => d.name);
    });
    assert.ok(!left.includes('awx-sounds'), String(left));
  });

  assert.deepEqual(page.problems, []);
});

/** Another sound file for each moment of the proxy browser, so a test can tell them apart. */
const PICKS = { tabopen: 'correct.mp3', tabclose: 'wrong.mp3', pageopen: 'tada.mp3', pagefail: 'trombone.mp3', download: 'kaching.mp3', connected: 'applause.mp3' };
const nameOfFile = ([src]) => src.replace(/^\/sounds\/|\.mp3$/g, '');

test('Settings > Sound: another sound for a moment, none, and back', options, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ARGS });
  t.after(async () => { await browser.close(); await srv.stop(); });
  // Room for 3 MB, from the start: Chrome looks only now and then how much there is.
  await (await (await browser.newPage()).createCDPSession()).send('Storage.overrideQuotaForOrigin', { origin: srv.base, quotaSize: 3e6 });
  const page = await opener(browser, srv.base)('/awprox', {});
  page.setDefaultTimeout(8000);
  await page.evaluate(listen);
  const heard = () => page.evaluate(() => { const tones = window.__tones; window.__tones = 0; return { files: window.__played.splice(0), tones: tones > 0 }; });
  const button = (label) => page.evaluate((l) => [...document.querySelectorAll('.modal button, .set-nav-item, .set-head button')].find((b) => b.textContent === l).click(), label);
  const settings = async () => {
    await page.click('.pb-tab');
    await page.evaluate(() => window.__awproxBrowser.navigate('awprox://settings'));
    await page.waitForSelector('.set-nav-item');
    await button('Sound');
    await page.waitForFunction(() => { const names = [...document.querySelectorAll('[data-setting="sound.picks"] .dim')]; return names.length && names.every((e) => e.textContent); });
  };
  const rows = () => page.$$eval('[data-setting="sound.picks"] .sync-row', (r) => Object.fromEntries(r.map((e) => [e.querySelector('.grow').textContent, e.querySelector('.dim').textContent])));
  const shows = (name) => page.waitForFunction((n) => [...document.querySelectorAll('[data-setting="sound.picks"] .sync-row')].find((r) => r.querySelector('.grow').textContent === 'A new tab').querySelector('.dim').textContent === n, {}, name);
  const change = async () => { await page.click('[aria-label="Change: A new tab"]'); await page.waitForSelector('.modal .snd-pad'); };
  const newTab = async (want, why) => {
    await heard();
    await page.click('.pb-tabs > [aria-label="New tab"]');
    await sleep(400); // long enough to hear what should not be there; a busy PC may need more for what should
    await page.waitForFunction((w) => window.__played.length >= w.files.length && (window.__tones || !w.tones), {}, want).catch(() => {});
    assert.deepEqual(await heard(), want, why);
  };
  const dog = '/sounds/lib/opengameart/dog-1.mp3';

  await newTab({ files: [], tones: true }, 'a quiet tone at first');
  await settings();

  const set = (id, value) => page.evaluate(async (k, v) => { (await import('/js/core/prefs.js')).prefs.set(k, v); }, id, value);

  await t.test('every moment is listed, with a sound that can be heard', async () => {
    const all = await rows();
    assert.equal(Object.keys(all).length, 12);
    assert.deepEqual([...new Set(Object.values(all))], ['Default']);
    await heard();
    await page.click('[aria-label="Play: A new tab"]');
    await sleep(100);
    assert.deepEqual(await heard(), { files: [], tones: true });
  });

  await t.test('a sound from the board', async () => {
    await change();
    await page.type('.modal input[type=search]', 'bark');
    await page.waitForFunction(() => document.querySelectorAll('.modal .snd-pad').length === 5);
    await page.click('.modal .snd-pad');
    await page.waitForFunction(() => window.__played.length);
    assert.deepEqual(await heard(), { files: [[dog, 0.6]], tones: false }, 'the click plays it');
    assert.deepEqual(await page.$$eval('.modal [aria-pressed=true]', (b) => b.map((e) => e.textContent)), ['All', 'Dog']);
    await button('Done');
    await shows('Dog');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Change: A new tab', 'the keyboard is where it was');
    await page.click('[aria-label="Play: A new tab"]');
    await page.waitForFunction(() => window.__played.length);
    assert.deepEqual((await heard()).files, [[dog, 0.3]], 'softer than on the board');
    await newTab({ files: [[dog, 0.3]], tones: false });
  });

  await t.test('no sound, and the default again', async () => {
    await settings();
    await change();
    await button('No sound');
    await shows('Off');
    await change();
    await button('No sound'); // once more: the window closes all the same
    assert.equal(await page.$('.modal'), null);
    await newTab({ files: [], tones: false });
    await settings();
    await change();
    await button('Default sound');
    await shows('Default');
    await newTab({ files: [], tones: true });
  });

  await t.test('a sound that is gone (removed, or picked on another device) gives the tone; the switch turns all of them off', async () => {
    for (const gone of ['own_gone', 'lib/none/none.mp3', '../api/health', 7]) {
      await set('sound.picks', { tabopen: gone });
      const asked = String(gone).startsWith('lib/') ? [[`/sounds/${gone}`, 0.3]] : []; // nothing but AWprox's own files
      await newTab({ files: asked, tones: true }, String(gone));
    }
    await settings();
    await shows('Default');
    await button('Reset section');
    assert.deepEqual(await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.get('sound.picks')), {});
    await set('sound.proxy', false);
    await newTab({ files: [], tones: false });
  });

  const rain = 'lib/opengameart/rain-1.mp3';
  const running = () => page.$$eval('audio', (a) => a.filter((x) => !x.paused).map((x) => new URL(x.src).pathname));

  await t.test('a long sound ends when its moment gets another one or none, and with its switch', async () => {
    await set('sound.proxy', true);
    for (const [id, value] of [['sound.picks', { tabopen: 'off' }], ['sound.proxy', false]]) {
      await set('sound.picks', { tabopen: rain });
      await newTab({ files: [[`/sounds/${rain}`, 0.3]], tones: false });
      assert.deepEqual(await running(), [`/sounds/${rain}`]);
      await set(id, value);
      assert.deepEqual(await running(), [], id);
    }
    await set('sound.proxy', true);
  });

  await t.test('of two sounds the later one is heard, however slowly the first one loads', async () => {
    await set('sound.picks', { tabopen: rain, tabclose: 'crickets.mp3' });
    await page.evaluate(async () => {
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = async function () { await play.call(this); if (this.src.includes('rain')) await new Promise((r) => { setTimeout(r, 500); }); };
      const { playSound } = await import('/js/os/sounds.js');
      playSound('tabopen'); playSound('tabclose');
    });
    await sleep(800);
    assert.deepEqual(await running(), ['/sounds/crickets.mp3']);
  });

  await t.test('volume 0 is silent also where a page cannot set the volume of a file (iPhone)', async () => {
    await set('sound.volume', 0);
    await page.evaluate(async () => { await (await import('/js/sound/player.js')).play('crickets.mp3'); });
    assert.deepEqual(await page.$$eval('audio', (a) => a.map((x) => x.muted).at(-1)), true);
    await set('sound.volume', 60);
  });

  await t.test('the dialog has room for the sounds on a small screen', async () => {
    await page.setViewport({ width: 740, height: 360 });
    await settings();
    await change();
    const [list, tile, board, buttons] = await page.evaluate(() => [document.querySelector('.modal .snd-list').clientHeight, document.querySelector('.modal .snd-tile').offsetHeight, document.querySelector('.modal .snd-list').getBoundingClientRect().bottom, document.querySelector('.modal .actions').getBoundingClientRect().top]);
    assert.ok(list > 1.5 * tile, `the list is ${list} px high, a sound ${tile}`);
    assert.ok(board <= buttons, 'and the buttons are below it');
    await button('Done');
    await page.setViewport({ width: 1280, height: 800 });
  });

  await t.test('no room left in the browser: that is said, and the sound is not listed', async () => {
    const long = path.join(srv.dir, 'long.wav');
    fs.writeFileSync(long, wav(600));
    await settings();
    await change();
    await button('Add your own');
    await (await page.waitForSelector('.modal input[type=file]')).uploadFile(long);
    await button('Add');
    await page.waitForFunction(() => document.querySelector('.modal .error-text:not([hidden])')?.textContent === 'This browser has no room left.');
    assert.equal(await page.evaluate(async () => (await (await import('/js/sound/player.js')).ownSounds()).length), 0);
    await button('Cancel');
    await button('Done');
  });

  await t.test('on a narrow phone the names can be read', async () => {
    await set('sound.picks', {});
    await page.setViewport({ width: 360, height: 740 });
    await settings();
    assert.deepEqual(await page.$$eval('.snd-picks .truncate', (els) => [els.length, els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)]), [12, []]);
    await page.setViewport({ width: 1280, height: 800 });
  });

  await t.test('nothing sounds before the first click', async () => {
    await page.reload({ waitUntil: 'networkidle2' });
    const cdp = await page.createCDPSession(); // Puppeteer's own evaluate() counts as a click
    const tryIt = async () => (await cdp.send('Runtime.evaluate', { expression: "import('/js/os/sounds.js').then((m) => m.playSound('tabopen'))", awaitPromise: true, returnByValue: true })).result.value;
    assert.equal(await tryIt(), false);
    await page.mouse.click(600, 400);
    assert.equal(await tryIt(), true);
  });

  await t.test('a browser that keeps nothing: your own sound does not claim to stay', async () => {
    await page.evaluateOnNewDocument(() => { IDBFactory.prototype.open = () => { throw new Error('blocked'); }; });
    await page.reload({ waitUntil: 'networkidle2' });
    await settings();
    await change();
    await button('Add your own');
    assert.match(await page.waitForSelector('.modal .hint').then((e) => e.evaluate((x) => x.textContent)), /until you close or reload/);
  });

  assert.deepEqual(page.problems, []);
});

test('the proxy browser: a sound for a tab, a page, a download and the connection', options, async (t) => {
  const { openLab } = require('./awx-lab');
  let late = null; // the connection of a picture that never ends by itself
  const { tab, A, open, until, problems } = await openLab(t, {
    pages: {
      '/': () => '<h1>one</h1><a id="next" href="/two">two</a> <a id="save" href="/file">file</a>',
      '/two': () => '<h1>two</h1>',
      '/file': () => ({ type: 'text/plain', body: 'text', headers: { 'content-disposition': 'attachment; filename="a.txt"' } }),
      '/gone': (req) => { req.socket.destroy(); return ''; },
      '/nothing': () => ({ status: 204, type: '', body: '' }),
      '/picture': () => ({ type: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }),
      '/slow': () => '<h1>slow</h1><img src="/late">',
      '/late': (req) => { if (late) return { type: 'image/png', body: 'none' }; late = req.socket; return { type: 'image/png', body: 'x', headers: { 'content-length': 9 } }; },
    },
  });
  await tab.evaluate(listen);
  await tab.evaluate(async (picks) => { (await import('/js/core/prefs.js')).prefs.set('sound.picks', picks); }, PICKS);
  /** Exactly these were heard, in this order, and nothing after them. */
  const heard = async (...want) => {
    await until(async () => (await tab.evaluate(() => window.__played.length)) >= want.length, `heard ${want}`).catch(() => {});
    await sleep(400);
    assert.deepEqual((await tab.evaluate(() => window.__played.splice(0))).map(nameOfFile), want);
  };
  const go = (where) => tab.evaluate((u) => { window.__awproxBrowser.navigate(u); }, A + where);
  await tab.mouse.click(700, 500);

  await t.test('a page that opens, by its address and by a link', async () => {
    const page = await open(`${A}/`);
    await heard('tada');
    await page.click('#next');
    await heard('tada');
  });
  await t.test('a page that could not open', async () => {
    await go('/gone');
    await heard('trombone');
  });
  await t.test('a download', async () => {
    const page = await open(`${A}/`);
    await heard('tada');
    await page.click('#save');
    await heard('kaching');
    await go('/file'); // typed: the page that was there stays, and has not opened again
    await heard('kaching');
  });
  await t.test('an address that answers with nothing, and a page that was left before it was there, are silent', async () => {
    await go('/nothing');
    await until(() => tab.evaluate(() => !window.__awproxBrowser.active.loading), 'it stays where it was');
    await heard();
    await go('/slow');
    await until(() => late && tab.evaluate(() => window.__awproxBrowser.active.frame.page?.url.endsWith('/slow')), 'it is on its way');
    await tab.evaluate(() => window.__awproxBrowser.goHome());
    late.destroy();
    await until(() => tab.evaluate(() => window.__awproxBrowser.active.frame.page.ready === 'complete'), 'it is there, behind the New Tab page');
    await heard();
  });
  await t.test("what cannot say whether it opened (a picture, the browser's own page about an error) is silent", async () => {
    await go('/picture');
    await until(() => tab.evaluate(() => window.__awproxBrowser.active.frame.page?.silent), 'it is on screen');
    await heard();
  });
  await t.test('in full screen pages are heard as well, and the shortcuts work', async () => {
    await tab.evaluate(() => window.__awproxBrowser.el.requestFullscreen());
    await open(`${A}/two`);
    await heard('tada');
    await tab.focus('.pb-omni-input');
    for (const [key, sound] of [['t', 'correct'], ['w', 'wrong']]) {
      await tab.keyboard.down('Alt');
      await tab.keyboard.press(key);
      await tab.keyboard.up('Alt');
      await heard(sound);
    }
    await tab.evaluate(() => document.exitFullscreen());
  });
  await t.test('the remote browser: once, when its page is there', async () => {
    await tab.evaluate(() => { window.__awproxBrowser.newTab({ internal: 'newtab' }); });
    await heard('correct');
    await tab.evaluate(async (u) => {
      (await import('/js/core/prefs.js')).prefs.set('proxy.remoteUrl', `${location.origin}/none?u={url}`);
      let t = performance.now(); performance.now = () => { t += 1000; return t; }; // so that two are never too close together to be heard
      const b = window.__awproxBrowser; b.active.remote = true; b.loadUrl(b.active, u);
    }, `${A}/`);
    await until(() => tab.evaluate(() => !window.__awproxBrowser.active.loading), 'its page is there');
    await heard('tada');
    await tab.evaluate(() => { delete performance.now; });
    await tab.evaluate(async () => { (await import('/js/core/prefs.js')).prefs.reset(['proxy.remoteUrl']); const b = window.__awproxBrowser; b.closeTab(b.active.id); });
    await heard('wrong');
  });
  await t.test('a new tab, a closed one, and the last one closed: one sound, not two', async () => {
    await tab.click('.pb-tabs > [aria-label="New tab"]');
    await heard('correct');
    await tab.click('.pb-tab.active .pb-tab-close');
    await heard('wrong');
    await tab.click('.pb-tab.active .pb-tab-close');
    await heard('wrong');
    assert.equal(await tab.$$eval('.pb-tab', (e) => e.length), 1);
  });
  await t.test('a page that loads in a tab nobody looks at is silent', async () => {
    await tab.evaluate((u) => { const b = window.__awproxBrowser; b.navigate(u); b.activate(b.newTab({ activate: false }).id); }, `${A}/two`);
    await heard();
  });
  await t.test('the proxy connects', async () => {
    await tab.evaluate(async () => { await (await import('/js/proxy/runtime.js')).runtime.reconnect(); });
    await heard('applause');
  });
  assert.deepEqual(problems, []);
});

test('a download in a Tor tab is heard as well, and listed nowhere', options, async (t) => {
  const { openLab } = require('./awx-lab');
  const { tab, A, open, until, problems } = await openLab(t, { tor: true, pages: {
    '/': () => '<a id="save" href="/file">file</a>',
    '/file': () => ({ type: 'text/plain', body: 'text', headers: { 'content-disposition': 'attachment; filename="a.txt"' } }),
  } });
  await tab.evaluate(listen);
  await tab.evaluate(async (picks) => { (await import('/js/core/prefs.js')).prefs.set('sound.picks', picks); }, PICKS);
  await (await open(`${A}/`)).click('#save');
  await until(() => tab.evaluate(() => window.__played.some(([file]) => file === '/sounds/kaching.mp3')), 'it is heard');
  assert.deepEqual(await tab.evaluate(async () => (await import('/js/proxy/library.js')).downloads.all()), []);
  assert.deepEqual(problems, []);
});

test('the proxy browser in an AWprox OS window: restored tabs are silent, and so is all behind the panic screen', options, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ARGS });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const page = await opener(browser, srv.base)('/os', { ...panic(), 'sound.picks': PICKS }, { seedOs: true });
  page.setDefaultTimeout(8000);
  await page.evaluateOnNewDocument(listen);
  await page.waitForSelector('.os-dock');
  await page.evaluate(async () => { (await import('/js/proxy/library.js')).sessionStore.save({ tabs: ['', 'http://127.0.0.1:9/', ''].map((url) => ({ url, internal: url ? '' : 'newtab', title: '' })), activeIndex: 1, at: Date.now() }); });
  await page.mouse.click(640, 300);
  await page.waitForFunction(() => performance.timeOrigin + performance.now() - (window.__awproxSounds.get('startup') ?? 0) > 2000); // the start-up tune plays alone
  // Not by evaluate(): that counts as a click, also inside the frame. Only the OS around it was clicked.
  const cdp = await page.createCDPSession();
  const quietly = async (expression) => (await cdp.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  await quietly("void window.__os.desktop.launch('browser')");
  for (let i = 0; i < 100 && !(await quietly("document.querySelector('.app-frame')?.contentWindow.__played?.length")); i++) await sleep(100);
  const frame = await (await page.$('.app-frame')).contentFrame();
  const heard = async () => { await sleep(400); return (await frame.evaluate(() => window.__played.splice(0))).map(nameOfFile); };
  let pageBefore = '';
  const pageThere = async () => { pageBefore = await (await frame.waitForFunction((old) => { const { loading, frame: f } = window.__awproxBrowser.active; return !loading && f?.page?.error && f.page.id !== old && f.page.id; }, {}, pageBefore)).jsonValue(); };
  const again = async () => { await frame.evaluate(() => { window.__awproxBrowser.navigate('http://127.0.0.1:9/'); }); await pageThere(); }; // no such page: it cannot open
  await pageThere();
  assert.equal(await frame.$$eval('.pb-tab', (e) => e.length), 3);
  assert.deepEqual(await heard(), ['applause'], 'the connection, and no tab and no page');
  await again();
  assert.deepEqual(await heard(), ['trombone'], 'but the next page is heard');
  const wm = (how) => page.evaluate((h) => { const all = window.__os.desktop.wm; all[h](all.byApp('browser')[0].id); }, how);
  await wm('minimize');
  await page.waitForSelector('.wm-win.min');
  await again();
  assert.deepEqual(await heard(), [], 'not while its window is minimized');
  await wm('focus');
  await page.waitForFunction(() => !document.querySelector('.wm-win.min'));
  await again();
  assert.deepEqual(await heard(), ['trombone']);
  const newTab = () => frame.evaluate(() => { window.__awproxBrowser.newTab(); });
  await newTab();
  assert.deepEqual(await heard(), ['correct']);
  await chord(page, COMBO);
  assert.equal(await frame.$$eval('audio', (a) => a.filter((x) => !x.paused).length), 0);
  await newTab();
  // Also a sound that was asked for a moment before the key: nothing new may start.
  const late = await frame.evaluate(async () => {
    const [{ play }, { trySound }] = await Promise.all([import('/js/sound/player.js'), import('/js/os/sounds.js')]);
    const tones = window.__tones;
    await trySound('tabopen');
    await trySound('open');
    return [await play('tada.mp3'), window.__tones - tones];
  });
  assert.deepEqual(late, [null, 0]);
  assert.deepEqual(await heard(), [], 'silent behind the panic screen');
  await chord(page, COMBO);
  await heard(); // the sound that was cut off goes on
  await newTab();
  assert.deepEqual(await heard(), ['correct']);
  const plays = (where, name) => where.evaluate(async (n) => (await import('/js/os/sounds.js')).playSound(n), name);
  assert.deepEqual([await plays(page, 'startup'), await plays(frame, 'tabclose')], [true, false], 'the start-up tune plays alone');
  assert.deepEqual(page.problems, []);
});
