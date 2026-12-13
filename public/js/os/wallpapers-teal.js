/* Teal and navy wallpapers that match the AWprox mark. Generated as SVG so there are no image files to ship. */
const wrap = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${body}</svg>`;
const vignette = '<radialGradient id="vig" cx="50%" cy="50%" r="75%"><stop offset=".55" stop-color="#05090e" stop-opacity="0"/><stop offset="1" stop-color="#05090e" stop-opacity=".7"/></radialGradient>';

/** The logo's ring and arrow path drawn very large and very faint. */
const mark = (x, y, scale, opacity) => `<g transform="translate(${x} ${y}) scale(${scale})" fill="none" stroke="#63e5cf" opacity="${opacity}"><circle cx="0" cy="0" r="22" stroke-width="1.2" stroke-opacity=".6"/><path d="M-17 4h15l8-12 14-.2M8-15l12 6.4-7.1 11.8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="-17" cy="4" r="3.2" fill="#63e5cf" stroke="none"/></g>`;

export const TEAL_ART = {
  tide: () => wrap(
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0d1620"/><stop offset="1" stop-color="#070c12"/></linearGradient>
     <radialGradient id="glow" cx="12%" cy="95%" r="70%"><stop offset="0" stop-color="#63e5cf" stop-opacity=".5"/><stop offset=".4" stop-color="#1f8f86" stop-opacity=".22"/><stop offset="1" stop-color="#063" stop-opacity="0"/></radialGradient>
     <radialGradient id="glow2" cx="90%" cy="8%" r="45%"><stop offset="0" stop-color="#3b82f6" stop-opacity=".2"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
     <linearGradient id="beam" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9ff" stop-opacity=".07"/><stop offset="1" stop-color="#9ff" stop-opacity="0"/></linearGradient>${vignette}`,
    `<rect width="1920" height="1080" fill="url(#bg)"/><rect width="1920" height="1080" fill="url(#glow)"/><rect width="1920" height="1080" fill="url(#glow2)"/>
     <polygon points="760,0 960,0 380,1080 180,1080" fill="url(#beam)"/><polygon points="1200,0 1300,0 900,1080 810,1080" fill="url(#beam)" opacity=".7"/>
     ${mark(1370, 470, 13, 0.16)}<rect width="1920" height="1080" fill="url(#vig)"/>`,
  ),
  lagoon: () => wrap(
    `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#08121b"/><stop offset=".6" stop-color="#0d2a30"/><stop offset="1" stop-color="#1b6d6a"/></linearGradient>${vignette}`,
    `<rect width="1920" height="1080" fill="url(#sky)"/>
     <circle cx="1450" cy="330" r="150" fill="#63e5cf" opacity=".12"/><circle cx="1450" cy="330" r="70" fill="#9ff3e3" opacity=".55"/>
     <path d="M0 700C240 640 420 760 700 700S1160 620 1420 690 1760 740 1920 680V1080H0Z" fill="#0f4a4d" opacity=".75"/>
     <path d="M0 790C260 730 480 850 760 790S1200 720 1480 790 1780 830 1920 780V1080H0Z" fill="#0b3a3f" opacity=".9"/>
     <path d="M0 890C300 840 520 940 820 890S1260 830 1540 890 1820 930 1920 890V1080H0Z" fill="#082b31"/>
     <path d="M0 985C320 950 560 1020 900 985S1340 940 1620 985 1850 1010 1920 990V1080H0Z" fill="#061f25"/><rect width="1920" height="1080" fill="url(#vig)"/>`,
  ),
  circuit: () => wrap(
    `<pattern id="dots" width="48" height="48" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="#63e5cf" opacity=".18"/></pattern>
     <radialGradient id="core" cx="50%" cy="50%" r="55%"><stop offset="0" stop-color="#14343a"/><stop offset="1" stop-color="#070c12"/></radialGradient>${vignette}`,
    `<rect width="1920" height="1080" fill="url(#core)"/><rect width="1920" height="1080" fill="url(#dots)"/>
     <g fill="none" stroke="#63e5cf" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity=".5">
       <path d="M0 300h380l90-130h420l110 130h300"/><path d="M0 760h520l80 90h360l100-120h380"/><path d="M1920 480h-420l-80 110h-300"/><path d="M640 0v220l80 80"/><path d="M1300 1080v-230l-90-90"/></g>
     <g fill="#63e5cf"><circle cx="380" cy="300" r="7"/><circle cx="890" cy="170" r="7"/><circle cx="1290" cy="300" r="7"/><circle cx="520" cy="760" r="7"/><circle cx="960" cy="850" r="7"/><circle cx="1500" cy="480" r="7"/></g>
     ${mark(960, 540, 7, 0.28)}<rect width="1920" height="1080" fill="url(#vig)"/>`,
  ),
  deepsea: () => wrap(
    `<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c2230"/><stop offset="1" stop-color="#040910"/></linearGradient>
     <linearGradient id="ray" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9ff3e3" stop-opacity=".22"/><stop offset="1" stop-color="#9ff3e3" stop-opacity="0"/></linearGradient>${vignette}`,
    `<rect width="1920" height="1080" fill="url(#sea)"/>
     <polygon points="500,0 700,0 420,1080 140,1080" fill="url(#ray)"/><polygon points="980,0 1100,0 960,1080 760,1080" fill="url(#ray)" opacity=".7"/><polygon points="1450,0 1600,0 1500,1080 1250,1080" fill="url(#ray)" opacity=".5"/>
     ${Array.from({ length: 46 }, (_, i) => `<circle cx="${(i * 419) % 1920}" cy="${(i * 263) % 1080}" r="${1 + (i % 4)}" fill="#bff" opacity="${(0.08 + (i % 5) * 0.05).toFixed(2)}"/>`).join('')}
     <rect width="1920" height="1080" fill="url(#vig)"/>`,
  ),
};

export const TEAL_LIST = [
  { id: 'tide', name: 'Tide' },
  { id: 'lagoon', name: 'Lagoon' },
  { id: 'circuit', name: 'Circuit' },
  { id: 'deepsea', name: 'Deep sea' },
];
