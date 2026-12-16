'use strict';
/**
 * Builds the Movies app's list, public/js/os/apps/films.js, and a still of each film, public/img/movies/<id>.webp.
 * Every film is free and legal to watch: public domain in the US, or an open movie under a Creative Commons license,
 * as its Internet Archive record says (checked here). Each one is also played through AWprox's own engine in Chrome:
 * a film that does not start, seek and play is left out. Run again to check the list: npm run build:movies
 * Needs Chrome or Edge, and takes a few minutes (the films stream from the Internet Archive).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server/app');

const ROOT = path.join(__dirname, '..');
const LIST = path.join(ROOT, 'public', 'js', 'os', 'apps', 'films.js');
const STILLS = path.join(ROOT, 'public', 'img', 'movies');
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const OPEN = /creativecommons\.org\/(licenses\/by\/|publicdomain\/)|^https?:\/\/creativecommons\.org\/licenses\/publicdomain/i;

// id, title, year, genre, about, Internet Archive item, file
const CLASSICS = [
  ['night-of-the-living-dead', 'Night of the Living Dead', 1968, 'Horror', 'Strangers barricade a farmhouse as the dead rise.', 'Night.Of.The.Living.Dead_1080p', 'NightOfTheLivingDead_1080p.mp4'],
  ['his-girl-friday', 'His Girl Friday', 1940, 'Comedy', 'A fast-talking editor tries to win back his star reporter.', 'his_girl_friday', 'his_girl_friday.mp4'],
  ['the-general', 'The General', 1926, 'Comedy · Silent', 'Buster Keaton chases his stolen locomotive across the lines.', 'The_General_Buster_Keaton', 'The_General.mp4'],
  ['nosferatu', 'Nosferatu', 1922, 'Horror · Silent', 'F. W. Murnau\'s silent vampire classic.', 'Nosferatu1922', 'Nosferatu.mp4'],
  ['detour', 'Detour', 1945, 'Film noir', 'A hitchhiking pianist\'s trip west goes very wrong.', 'Detour', 'Detour.mp4'],
  ['carnival-of-souls', 'Carnival of Souls', 1962, 'Horror', 'After a car crash, a church organist is drawn to a deserted pavilion.', 'CarnivalofSouls', 'CarnivalOfSouls.mp4'],
  ['house-on-haunted-hill', 'House on Haunted Hill', 1959, 'Horror', 'A millionaire pays five guests to spend one night in a haunted house.', 'The_House_On_Haunted_Hill', 'The_House_On_Haunted_Hill.mp4'],
  ['the-stranger', 'The Stranger', 1946, 'Film noir', 'An investigator hunts a war criminal hiding in a quiet town (Orson Welles).', 'TheStranger_0', 'The_Stranger.mp4'],
  ['scarlet-street', 'Scarlet Street', 1945, 'Film noir', 'Fritz Lang\'s tale of a lonely painter drawn into a con.', 'ScarletStreet', 'Scarlet_Street.mp4'],
  ['royal-wedding', 'Royal Wedding', 1951, 'Musical', 'Fred Astaire dances on the ceiling in this musical set in London.', 'royal_wedding', 'royal_wedding.mp4'],
  ['my-man-godfrey', 'My Man Godfrey', 1936, 'Comedy', 'A rich family hires a "forgotten man" as their butler.', 'MyManGodfrey1936', 'MyManGodfrey1936.mp4'],
  ['meet-john-doe', 'Meet John Doe', 1941, 'Drama', 'A made-up letter turns a drifter into a national hero (Frank Capra).', 'meet_john_doe', 'meet_john_doe.mp4'],
  ['gullivers-travels', 'Gulliver\'s Travels', 1939, 'Animation', 'The Fleischer studio\'s animated voyage to Lilliput.', 'gullivers_travels1939', 'gullivers_travels1939.mp4'],
  ['the-last-man-on-earth', 'The Last Man on Earth', 1964, 'Sci-fi', 'Vincent Price as the lone survivor of a plague.', 'TheLastManOnEarth_72', 'the_last_man_on_earth.mp4'],
  ['the-little-shop-of-horrors', 'The Little Shop of Horrors', 1960, 'Comedy', 'A flower-shop clerk raises a plant with a taste for blood.', 'The_Little_Shop_of_Horrors.mpeg', 'The_Little_Shop_of_Horrors.mp4'],
  ['doa', 'D.O.A.', 1950, 'Film noir', 'A poisoned man has days to find out who killed him.', 'thoseguysontheradio_gmail_Doa', 'doa_1949.mp4'],
  ['kansas-city-confidential', 'Kansas City Confidential', 1952, 'Film noir', 'A framed driver tracks down the men behind a robbery.', 'kansascityconfidencial', 'kansascityconfidencial.mp4'],
  ['the-hitch-hiker', 'The Hitch-Hiker', 1953, 'Film noir', 'Two friends on a fishing trip give a ride to a killer (Ida Lupino).', 'Hitch_Hiker', 'Hitch-Hiker.mp4'],
  ['nothing-sacred', 'Nothing Sacred', 1937, 'Comedy', 'A reporter turns a small-town woman\'s illness into a big story.', 'NothingSacred', 'NothingSacred.mp4'],
  ['angel-and-the-badman', 'Angel and the Badman', 1947, 'Western', 'John Wayne plays a gunman taken in by a Quaker family.', 'angel_and_the_badman', 'angel_and_the_badman.mp4'],
  ['beat-the-devil', 'Beat the Devil', 1953, 'Comedy', 'Humphrey Bogart and a band of crooks wait for a boat to Africa.', 'BeatTheDevil1953', 'BeatTheDevil1954.mp4'],
  ['sherlock-jr', 'Sherlock Jr.', 1924, 'Comedy · Silent', 'A projectionist dreams himself into the film he is showing (Buster Keaton).', 'sherlockjr1924_201909', 'Sherlock Jr. - Buster Keaton (1924) HD [720p].mp4'],
  ['the-phantom-of-the-opera', 'The Phantom of the Opera', 1925, 'Horror · Silent', 'Lon Chaney as the masked man under the Paris opera house.', 'ThePhantomOfTheOpera1925WithNewSynchronizedScore', 'ThePhantomOfTheOperaA05.mp4'],
  ['a-trip-to-the-moon', 'A Trip to the Moon', 1902, 'Sci-fi · Silent', 'Georges Méliès fires astronomers to the Moon from a cannon.', 'ATripToTheMoon20Fps', 'TripToTheMoon20Fps.mp4'],
  ['the-brain-that-wouldnt-die', 'The Brain That Wouldn\'t Die', 1962, 'Sci-fi', 'A surgeon keeps his fiancée\'s head alive in his lab.', 'TheBrainThatWouldntDie_165', 'TheBrainThatWouldNotDie1962.mp4'],
  ['plan-9-from-outer-space', 'Plan 9 from Outer Space', 1959, 'Sci-fi', 'Aliens raise the dead in Ed Wood\'s famously odd B-movie.', 'plan-9-from-outer-space', 'plan-9-from-outer-space.mp4'],
  ['reefer-madness', 'Reefer Madness', 1936, 'Drama', 'A 1930s scare film, now watched as an unintended comedy.', 'reefer_madness1938', 'reefer_madness1938.mp4'],
];
const OPEN_MOVIES = [
  ['big-buck-bunny', 'Big Buck Bunny', 2008, 'Animation', 'A giant rabbit gets even with three bullying rodents.', 'BigBuckBunny_124', 'Content/big_buck_bunny_720p_surround.mp4'],
  ['sintel', 'Sintel', 2010, 'Animation', 'A young woman searches for the baby dragon she raised.', 'Sintel', 'sintel-2048-stereo.mp4'],
  ['tears-of-steel', 'Tears of Steel', 2012, 'Sci-fi', 'Scientists in Amsterdam try to save the world from robots.', 'Tears-of-Steel', 'tears_of_steel_1080p.mp4'],
  ['elephants-dream', 'Elephants Dream', 2006, 'Animation', 'Two men explore a strange, endless machine.', 'ElephantsDream', 'ed_1024.mp4'],
  ['cosmos-laundromat', 'Cosmos Laundromat', 2015, 'Animation', 'A sheep tired of life meets a salesman who offers him new ones.', 'CosmosLaundromatFirstCycle', 'Cosmos Laundromat - First Cycle (1080p).mp4'],
];
const FILMS = [...CLASSICS.map((f) => [...f, 'classic']), ...OPEN_MOVIES.map((f) => [...f, 'open'])];

/** In the page: play a film from its engine address. Its length and size, a still (not a dark frame), or an error. */
async function play(src, width, height) {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  document.body.append(v);
  const wait = (name) => new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error(`no ${name} in 60 s`)), 60000);
    v.addEventListener(name, () => { clearTimeout(t); ok(); }, { once: true });
    v.addEventListener('error', () => { clearTimeout(t); fail(new Error(`media error ${v.error?.code}: ${v.error?.message || ''}`)); }, { once: true });
  });
  const frame = () => Promise.race([new Promise((ok) => v.requestVideoFrameCallback?.(() => ok())), new Promise((ok) => setTimeout(ok, 1500))]);
  try {
    v.src = src;
    await wait('loadedmetadata');
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let still = '';
    for (const at of [0.15, 0.3, 0.45]) {
      v.currentTime = v.duration * at;
      await wait('seeked');
      await frame();
      const s = Math.max(width / v.videoWidth, height / v.videoHeight); // fill the card, cropped evenly
      ctx.drawImage(v, (v.videoWidth - width / s) / 2, (v.videoHeight - height / s) / 2, width / s, height / s, 0, 0, width, height);
      const px = ctx.getImageData(0, 0, width, height).data;
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
      still = canvas.toDataURL('image/webp', 0.7);
      if (sum / (px.length / 4) / 3 > 40) break;
    }
    const from = v.currentTime;
    await v.play();
    for (let i = 0; i < 60 && v.currentTime - from < 1; i++) await new Promise((ok) => setTimeout(ok, 250));
    if (v.currentTime - from < 1) throw new Error('it did not play on');
    return { duration: v.duration, width: v.videoWidth, height: v.videoHeight, still };
  } catch (err) {
    return { error: err.message };
  } finally {
    v.removeAttribute('src');
    v.load();
    v.remove();
  }
}

async function check(page, [id, title, year, genre, about, item, file, kind]) {
  const r = await fetch(`https://archive.org/metadata/${encodeURIComponent(item)}/metadata`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
  const meta = (await r.json()).result || {};
  const license = String(meta.licenseurl || '');
  if (!OPEN.test(license)) throw new Error(`its record names no open license (${license || 'none'})`);
  const url = `https://archive.org/download/${encodeURIComponent(item)}/${file.split('/').map(encodeURIComponent).join('/')}`;
  const src = `/ax/${Buffer.from('https://archive.org').toString('base64url')}${new URL(url).pathname}`;
  let timer;
  const got = await Promise.race([page.evaluate(play, src, 400, 225), new Promise((ok) => { timer = setTimeout(() => ok({ error: 'timed out' }), 180000); })]).finally(() => clearTimeout(timer));
  if (got.error) throw new Error(got.error);
  fs.writeFileSync(path.join(STILLS, `${id}.webp`), Buffer.from(got.still.split(',')[1], 'base64'));
  const credit = /licenses\/by\//i.test(license) ? [].concat(meta.creator || 'Blender Foundation').join(', ') : 'Public domain';
  console.log(`ok: ${title} (${Math.round(got.duration / 60)} min, ${got.width}x${got.height})`);
  return { id, title, year, minutes: Math.round(got.duration / 60), genre, about, kind, url, page: `https://archive.org/details/${item}`, license, credit };
}

(async () => {
  if (!CHROME) throw new Error('Chrome or Edge is needed to play the films (set CHROME_PATH).');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-movies-'));
  const app = await createApp({ env: { PORT: '0', HOST: '127.0.0.1', LOG_LEVEL: 'silent', DATA_DIR: dir, SQLITE_PATH: path.join(dir, 'movies.db'), RATE_LIMIT_SCALE: '1000', STATIC_PRECOMPRESS: 'false' } });
  const { port } = await app.start();
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  fs.mkdirSync(STILLS, { recursive: true });
  const kept = [];
  /** Checks films, `workers` at a time, each in its own browser context (Chrome allows 6 connections to a server per
   * context, and a film can hold two). Returns the ones that failed. */
  const run = async (films, workers, last) => {
    const queue = [...films];
    const failed = [];
    await Promise.all(Array.from({ length: workers }, async () => {
      const page = await (await browser.createBrowserContext()).newPage();
      await page.goto(`http://127.0.0.1:${port}/ax/rt.js`); // a page of this server, so its /ax/ addresses are its own
      for (let film = queue.shift(); film; film = queue.shift()) {
        try { kept.push(await check(page, film)); } catch (err) { failed.push(film); console.log(`${last ? 'left out' : 'will retry'}: ${film[1]} (${err.message})`); }
      }
    }));
    return failed;
  };
  try {
    await run(await run(FILMS, 4, false), 1, true); // the ones that failed get a second try, alone
  } finally {
    await browser.close();
    await app.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const order = FILMS.map((f) => f[0]);
  kept.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  for (const f of fs.readdirSync(STILLS)) if (!kept.some((k) => `${k.id}.webp` === f)) fs.rmSync(path.join(STILLS, f)); // films left out
  fs.writeFileSync(LIST, `/* Made by scripts/build-movies.js (npm run build:movies): free, legal films, each one played through AWprox's engine
 * before it was listed. A still of each is in /img/movies/<id>.webp. Data only. */
export const FILMS = ${JSON.stringify(kept, null, 2)};
`);
  console.log(`${kept.length} of ${FILMS.length} films listed.`);
})().catch((err) => { console.error(err); process.exit(1); });
