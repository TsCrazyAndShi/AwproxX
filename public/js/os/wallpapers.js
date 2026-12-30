/* Built-in wallpapers, generated as SVG so there are no image files to ship. The layered silks first (wallpapers-silk.js), then ribbons, teal and navy, and the original reds. */
import { createIdbStore } from '../core/storage.js';
import { svgDataUrl } from '../core/brand.js';
import { TEAL_ART, TEAL_LIST } from './wallpapers-teal.js';
import { SILK_ART, SILK_LIST } from './wallpapers-silk.js';

const wrap = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${body}</svg>`;

const stars = (n, seed = 7) => {
  let s = seed;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  let out = '';
  for (let i = 0; i < n; i++) out += `<circle cx="${(r() * 1920).toFixed(0)}" cy="${(r() * 700).toFixed(0)}" r="${(0.5 + r() * 1.3).toFixed(1)}" fill="#fff" opacity="${(0.15 + r() * 0.6).toFixed(2)}"/>`;
  return out;
};

const ART = {
  ...SILK_ART,
  ...TEAL_ART,
  ribbons: () => wrap(
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#050f26"/><stop offset=".55" stop-color="#0a2658"/><stop offset="1" stop-color="#113b86"/></linearGradient>
     <linearGradient id="r1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1d6bff" stop-opacity="0"/><stop offset=".5" stop-color="#3d8bff" stop-opacity=".8"/><stop offset="1" stop-color="#a6d8ff" stop-opacity=".9"/></linearGradient>
     <linearGradient id="r2" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0e4bd6" stop-opacity=".15"/><stop offset="1" stop-color="#63e5cf" stop-opacity=".7"/></linearGradient>
     <filter id="soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="16"/></filter>`,
    `<rect width="1920" height="1080" fill="url(#bg)"/><g filter="url(#soft)">
     <path d="M-100,900 C400,700 700,300 1200,380 C1600,440 1800,250 2020,120 L2020,330 C1780,470 1600,640 1180,600 C720,560 420,900 -100,1080Z" fill="url(#r1)"/>
     <path d="M-100,1000 C500,860 900,520 1350,560 C1700,590 1850,420 2020,330 L2020,520 C1840,620 1690,760 1330,740 C900,720 560,1000 -100,1120Z" fill="url(#r2)" opacity=".8"/></g>
     <path d="M-100,900 C400,700 700,300 1200,380 C1600,440 1800,250 2020,120" fill="none" stroke="#cfe6ff" stroke-opacity=".3" stroke-width="2"/>`,
  ),
  ember: () => wrap(
    `<radialGradient id="g1" cx="14%" cy="92%" r="75%"><stop offset="0" stop-color="#ff2d55" stop-opacity=".85"/><stop offset=".35" stop-color="#9f1239" stop-opacity=".45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
     <radialGradient id="g2" cx="92%" cy="10%" r="45%"><stop offset="0" stop-color="#ff6a3d" stop-opacity=".22"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
     <linearGradient id="beam" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".09"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
     <radialGradient id="vig" cx="50%" cy="50%" r="75%"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></radialGradient>`,
    `<rect width="1920" height="1080" fill="#050507"/><rect width="1920" height="1080" fill="url(#g1)"/><rect width="1920" height="1080" fill="url(#g2)"/>
     <polygon points="700,0 900,0 300,1080 100,1080" fill="url(#beam)"/><polygon points="1150,0 1250,0 850,1080 760,1080" fill="url(#beam)" opacity=".7"/><polygon points="1600,0 1720,0 1250,1080 1130,1080" fill="url(#beam)" opacity=".5"/>
     <rect width="1920" height="1080" fill="url(#vig)"/>`,
  ),
  peaks: () => wrap(
    `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#030204"/><stop offset=".55" stop-color="#2a0510"/><stop offset="1" stop-color="#7a1022"/></linearGradient>
     <radialGradient id="sun" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ff7a45"/><stop offset=".45" stop-color="#e11d48"/><stop offset="1" stop-color="#e11d48" stop-opacity="0"/></radialGradient>`,
    `<rect width="1920" height="1080" fill="url(#sky)"/>${stars(70)}
     <circle cx="1330" cy="610" r="340" fill="url(#sun)" opacity=".55"/><circle cx="1330" cy="610" r="150" fill="#ff5a3c"/>
     <polygon points="0,760 180,640 330,720 520,560 700,700 880,600 1060,740 1240,640 1420,730 1620,580 1800,700 1920,650 1920,1080 0,1080" fill="#420816"/>
     <polygon points="0,860 140,760 300,840 480,720 650,830 860,700 1040,840 1250,740 1450,850 1650,730 1920,860 1920,1080 0,1080" fill="#26040c"/>
     <polygon points="0,960 200,880 380,950 560,860 760,950 980,870 1180,960 1400,880 1620,960 1800,890 1920,950 1920,1080 0,1080" fill="#12020a"/>
     <polygon points="0,1030 240,990 500,1040 780,1000 1060,1045 1340,1000 1620,1040 1920,1010 1920,1080 0,1080" fill="#050105"/>`,
  ),
  eclipse: () => wrap(
    `<radialGradient id="bg" cx="50%" cy="50%" r="70%"><stop offset="0" stop-color="#170309"/><stop offset="1" stop-color="#020203"/></radialGradient>
     <radialGradient id="cor" cx="50%" cy="50%" r="50%"><stop offset=".5" stop-color="#ff2d55" stop-opacity="0"/><stop offset=".6" stop-color="#ff4d6d" stop-opacity=".95"/><stop offset=".68" stop-color="#e11d48" stop-opacity=".45"/><stop offset="1" stop-color="#e11d48" stop-opacity="0"/></radialGradient>
     <radialGradient id="halo" cx="50%" cy="50%" r="50%"><stop offset=".3" stop-color="#e11d48" stop-opacity=".22"/><stop offset="1" stop-color="#e11d48" stop-opacity="0"/></radialGradient>`,
    `<rect width="1920" height="1080" fill="url(#bg)"/>${stars(60, 11)}
     <circle cx="960" cy="540" r="780" fill="url(#halo)"/><circle cx="960" cy="540" r="480" fill="url(#cor)"/><circle cx="960" cy="540" r="262" fill="#000"/>`,
  ),
  redline: () => {
    let grid = '';
    for (let i = -16; i <= 16; i++) grid += `<line x1="960" y1="620" x2="${960 + i * 260}" y2="1080" stroke="#ff2d55" stroke-opacity=".35" stroke-width="1.5"/>`;
    for (let i = 1; i <= 12; i++) { const y = 620 + (i * i * 3.2); grid += `<line x1="0" y1="${y}" x2="1920" y2="${y}" stroke="#ff2d55" stroke-opacity="${(0.12 + i * 0.03).toFixed(2)}" stroke-width="1.5"/>`; }
    let stripes = '';
    for (let i = 0; i < 7; i++) stripes += `<rect x="640" y="${430 + i * 26}" width="640" height="${4 + i * 2}" fill="#000"/>`;
    return wrap(
      `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#030205"/><stop offset="1" stop-color="#3a0714"/></linearGradient>
       <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff7a45"/><stop offset="1" stop-color="#e11d48"/></linearGradient>
       <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a0410"/><stop offset="1" stop-color="#040205"/></linearGradient>`,
      `<rect width="1920" height="1080" fill="url(#sky)"/>${stars(50, 5)}<circle cx="960" cy="520" r="210" fill="url(#sun)"/>${stripes}
       <rect y="620" width="1920" height="460" fill="url(#floor)"/>${grid}<rect y="600" width="1920" height="40" fill="#ff2d55" opacity=".25"/>`,
    );
  },
  nebula: () => wrap(
    `<radialGradient id="a" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ff2d55" stop-opacity=".8"/><stop offset="1" stop-color="#ff2d55" stop-opacity="0"/></radialGradient>
     <radialGradient id="b" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#a21caf" stop-opacity=".6"/><stop offset="1" stop-color="#a21caf" stop-opacity="0"/></radialGradient>
     <radialGradient id="c" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#f97316" stop-opacity=".45"/><stop offset="1" stop-color="#f97316" stop-opacity="0"/></radialGradient>`,
    `<rect width="1920" height="1080" fill="#040306"/><circle cx="520" cy="640" r="620" fill="url(#a)"/><circle cx="1280" cy="380" r="560" fill="url(#b)"/><circle cx="1500" cy="860" r="480" fill="url(#c)"/><circle cx="900" cy="300" r="340" fill="url(#a)" opacity=".55"/>${stars(110, 3)}`,
  ),
  moon: () => wrap(
    `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050102"/><stop offset="1" stop-color="#2b0510"/></linearGradient>
     <radialGradient id="m" cx="42%" cy="40%" r="70%"><stop offset="0" stop-color="#ff6b57"/><stop offset=".55" stop-color="#c81e3a"/><stop offset="1" stop-color="#5a0a1c"/></radialGradient>
     <radialGradient id="glow" cx="50%" cy="50%" r="50%"><stop offset=".4" stop-color="#ff2d55" stop-opacity=".4"/><stop offset="1" stop-color="#ff2d55" stop-opacity="0"/></radialGradient>`,
    `<rect width="1920" height="1080" fill="url(#sky)"/>${stars(120, 9)}<circle cx="1260" cy="420" r="520" fill="url(#glow)"/><circle cx="1260" cy="420" r="230" fill="url(#m)"/>
     <circle cx="1190" cy="380" r="34" fill="#000" opacity=".16"/><circle cx="1320" cy="470" r="48" fill="#000" opacity=".14"/><circle cx="1240" cy="500" r="22" fill="#000" opacity=".16"/>
     <path d="M0,820 C260,720 520,800 780,760 C1040,720 1300,820 1560,770 C1740,740 1850,780 1920,760 L1920,1080 L0,1080Z" fill="#12030a"/>
     <path d="M0,930 C300,860 560,950 860,900 C1180,850 1440,960 1700,900 C1800,880 1870,900 1920,890 L1920,1080 L0,1080Z" fill="#070105"/>`,
  ),
  carbon: () => wrap(
    `<pattern id="p" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="14" height="14" fill="#0b0b0e"/><rect width="7" height="7" fill="#15151a"/><rect x="7" y="7" width="7" height="7" fill="#15151a"/></pattern>
     <linearGradient id="e1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e11d48" stop-opacity=".55"/><stop offset=".25" stop-color="#e11d48" stop-opacity="0"/></linearGradient>
     <linearGradient id="e2" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#e11d48" stop-opacity=".4"/><stop offset=".3" stop-color="#e11d48" stop-opacity="0"/></linearGradient>
     <radialGradient id="vig" cx="50%" cy="50%" r="75%"><stop offset=".4" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".8"/></radialGradient>`,
    `<rect width="1920" height="1080" fill="url(#p)"/><rect width="1920" height="1080" fill="url(#e1)"/><rect width="1920" height="1080" fill="url(#e2)"/><rect width="1920" height="1080" fill="url(#vig)"/>`,
  ),
  smoke: () => wrap(
    `<filter id="b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="38"/></filter>
     <linearGradient id="s1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e11d48" stop-opacity=".7"/><stop offset="1" stop-color="#7f1230" stop-opacity=".25"/></linearGradient>
     <linearGradient id="s2" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#ff5a3c" stop-opacity=".5"/><stop offset="1" stop-color="#4c0a1c" stop-opacity=".2"/></linearGradient>`,
    `<rect width="1920" height="1080" fill="#050406"/><g filter="url(#b)">
     <path d="M-100,820 C200,520 520,900 820,640 C1120,380 1400,760 1700,520 C1850,400 1950,460 2020,420 L2020,1180 L-100,1180Z" fill="url(#s1)"/>
     <path d="M-100,960 C240,760 560,1000 900,800 C1240,600 1500,940 1800,740 L2020,700 L2020,1180 L-100,1180Z" fill="url(#s2)"/>
     <path d="M-100,300 C260,120 560,360 900,200 C1240,40 1500,300 1800,140 L2020,100 L2020,-100 L-100,-100Z" fill="url(#s2)" opacity=".7"/></g>`,
  ),
  midnight: () => wrap(
    `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#06070b"/><stop offset="1" stop-color="#0e121c"/></linearGradient>
     <radialGradient id="h" cx="70%" cy="20%" r="55%"><stop offset="0" stop-color="#6b7aa8" stop-opacity=".18"/><stop offset="1" stop-color="#6b7aa8" stop-opacity="0"/></radialGradient>`,
    `<rect width="1920" height="1080" fill="url(#g)"/><rect width="1920" height="1080" fill="url(#h)"/>${stars(60, 21)}`,
  ),
  aurora: () => wrap(
    `<filter id="b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="26"/></filter>
     <linearGradient id="c1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff2d55" stop-opacity="0"/><stop offset=".5" stop-color="#ff2d55" stop-opacity=".75"/><stop offset="1" stop-color="#7c1d6f" stop-opacity="0"/></linearGradient>
     <linearGradient id="c2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f97316" stop-opacity="0"/><stop offset=".5" stop-color="#f97316" stop-opacity=".55"/><stop offset="1" stop-color="#e11d48" stop-opacity="0"/></linearGradient>`,
    `<rect width="1920" height="1080" fill="#030205"/>${stars(90, 13)}<g filter="url(#b)">
     <path d="M-50,500 C300,200 560,640 900,380 C1240,120 1520,520 1960,260 L1960,520 C1520,780 1240,380 900,640 C560,900 300,460 -50,760Z" fill="url(#c1)"/>
     <path d="M-50,640 C300,380 600,760 940,520 C1280,280 1560,640 1960,420 L1960,600 C1560,820 1280,460 940,700 C600,940 300,560 -50,820Z" fill="url(#c2)"/></g>`,
  ),
};

export const WALLPAPERS = [
  ...SILK_LIST,
  { id: 'ribbons', name: 'Ribbons' },
  ...TEAL_LIST,
  { id: 'ember', name: 'Ember' },
  { id: 'peaks', name: 'Crimson Peaks' },
  { id: 'eclipse', name: 'Eclipse' },
  { id: 'redline', name: 'Redline' },
  { id: 'nebula', name: 'Nebula' },
  { id: 'moon', name: 'Blood Moon' },
  { id: 'carbon', name: 'Carbon' },
  { id: 'smoke', name: 'Smoke' },
  { id: 'aurora', name: 'Red Aurora' },
  { id: 'midnight', name: 'Midnight' },
];

const urlCache = new Map();
/** A built-in wallpaper as an address. Some have a day and a night version (`theme`). */
export function wallpaperUrl(id, theme = 'dark') {
  if (!ART[id]) id = 'tideline';
  const key = `${id} ${theme}`;
  if (!urlCache.has(key)) urlCache.set(key, svgDataUrl(ART[id](theme)));
  return urlCache.get(key);
}

// ---------------------------------------------------------------- custom wallpaper (stored locally)
const store = createIdbStore('wallpaper');
let customUrl = '';

export async function loadCustomWallpaper() {
  try {
    const blob = await store.get('custom');
    if (!blob) return '';
    if (customUrl) URL.revokeObjectURL(customUrl);
    customUrl = URL.createObjectURL(blob);
    return customUrl;
  } catch {
    return '';
  }
}

/** Downscale to at most 2560px wide and save as JPEG so it stays small. */
export async function saveCustomWallpaper(file) {
  if (!/^image\//.test(file.type)) throw new Error('Choose an image file.');
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2560 / bmp.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
  await store.set('custom', blob);
  return loadCustomWallpaper();
}

export async function clearCustomWallpaper() {
  await store.delete('custom');
  if (customUrl) URL.revokeObjectURL(customUrl);
  customUrl = '';
}

/** Whether a wallpaper is so light that dark text reads better on it: its left side, where the icons are, on average. */
export async function isBright(css) {
  try {
    const img = new Image();
    img.src = css.slice(5, -2); // url("...")
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: 36, height: 12 }).getContext('2d', { willReadFrequently: true });
    c.drawImage(img, 0, 0, 36, 12);
    const d = c.getImageData(0, 0, 12, 12).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    return sum / (d.length / 4) > 165;
  } catch { return false; }
}

/** CSS background-image value for a wallpaper id ('custom' uses the saved image). */
export async function wallpaperCss(id, theme) {
  if (id === 'custom') {
    const url = customUrl || (await loadCustomWallpaper());
    if (url) return `url("${url}")`;
    id = 'tideline';
  }
  return `url("${wallpaperUrl(id, theme)}")`;
}
