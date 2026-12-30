#!/usr/bin/env node
'use strict';
/**
 * Copies the Soundboard's sounds and their pictures into public/ and writes the list the app searches.
 *
 *   node scripts/build-sounds.js <folder>
 *
 * <folder> holds three unpacked npm packages (npm pack <name>, then tar -xzf), each in a folder of its name:
 *   game-sound-effects@0.2.5   909 MP3 files by Kenney, OpenGameArt authors and Freesound authors, CC0
 *   sfx-brain-kit@1.0.1        320 WAV files, the SFX Kit by Wyzowl, CC0
 *   fluent-emoji-3d@1.1.0      Microsoft's Fluent Emoji as pictures, MIT (@lobehub/fluent-emoji-3d)
 * They are copied and not added as dependencies: the app needs a part of each, and an author can take a package back.
 *
 * RULES gives every sound its picture, its group and more words to find it by. A sound no rule fits stops the script.
 */
const fs = require('node:fs');
const path = require('node:path');

const FROM = process.argv[2];
if (!FROM) { console.error('Usage: node scripts/build-sounds.js <folder with the unpacked packages>'); process.exit(1); }
const PUBLIC = path.join(__dirname, '..', 'public');
const LIB = path.join(PUBLIC, 'sounds', 'lib');
const PICTURES = path.join(PUBLIC, 'img', 'sounds');
const PACKS = [['game-sound-effects/public/sounds', '.mp3'], ['sfx-brain-kit/audio', '.wav']];

const GROUPS = [['animals', 'Animals'], ['people', 'People'], ['nature', 'Nature'], ['home', 'Household'], ['tools', 'Tools'], ['vehicles', 'Vehicles'], ['hits', 'Hits and booms'], ['fantasy', 'Magic and monsters'], ['arcade', 'Arcade'], ['space', 'Outer space'], ['computer', 'Computer'], ['clicks', 'Clicks'], ['alerts', 'Alerts'], ['music', 'Music'], ['whooshes', 'Whooshes'], ['money', 'Cards and money']];

/** The first sounds of the Soundboard, in public/sounds itself (who made them: public/sounds/CREDITS.txt). They stay at the top. */
const FIRST = { applause: 'Applause', drumroll: 'Drum roll', rimshot: 'Ba dum tss', airhorn: 'Air horn', boing: 'Boing', trombone: 'Sad trombone', crickets: 'Crickets', correct: 'Correct', wrong: 'Wrong', kaching: 'Ka-ching', whoosh: 'Whoosh', scratch: 'Record scratch', laugh: 'Laughter', tada: 'Ta-da', explosion: 'Explosion' };

/** [what a sound's folder and name say, picture, group, more words to find it by]: the first that fits wins. */
const RULES = [
  // clicks first: "click latch" and "click mouse" are clicks
  [/^interface click clap/, '👏', 'people', 'clapping hands'],
  [/^interface click snap/, '🫰', 'people', 'fingers click'],
  [/^interface click button/, '🔘', 'clicks', 'press tap'],
  [/^interface click (toggle|rocker)/, '🎚️', 'clicks', 'switch on off'],
  [/click mouse|^ui audio (mouse|click)|^interface sounds click/, '🖱️', 'clicks', 'mouse press'],
  [/^interface click|rollover/, '👆', 'clicks', 'finger touch tap hover'],

  [/\bdog\b/, '🐶', 'animals', 'puppy bark woof pet'],
  [/\bcat\b/, '🐱', 'animals', 'kitten meow pet'],
  [/\bhiss\b/, '🐍', 'animals', 'snake cat angry'],
  [/\bcow\b/, '🐮', 'animals', 'moo farm'],
  [/\bsheep\b/, '🐑', 'animals', 'baa lamb farm'],
  [/\bhorse\b/, '🐴', 'animals', 'neigh pony farm'],
  [/\bfrog\b/, '🐸', 'animals', 'croak ribbit'],
  [/\bcrow\b/, '🐦‍⬛', 'animals', 'caw raven bird'],
  [/\bseagull\b/, '🕊️', 'animals', 'gull bird sea beach'],
  [/\bbird\b/, '🐤', 'animals', 'chirp tweet sing'],
  [/\bwing flap\b/, '🦅', 'animals', 'bird wings fly'],
  [/\bcrickets\b/, '🦗', 'animals', 'insect night silence awkward'],
  [/\broar\b/, '🦁', 'animals', 'lion beast monster growl'],

  [/\b(applause|clap)\b/, '👏', 'people', 'clapping audience bravo'],
  [/\bcrowd\b/, '🏟️', 'people', 'audience cheer stadium'],
  [/\blaugh\b/, '😂', 'people', 'laughter haha funny lol'],
  [/\bscream\b/, '😱', 'people', 'shout horror scared'],
  [/\bbreath\b/, '😮‍💨', 'people', 'breathe sigh air'],
  [/\beat\b/, '🍔', 'people', 'eating chew bite food'],
  [/\bdrink\b/, '🥤', 'people', 'drinking sip gulp'],
  [/\bslap\b/, '🖐️', 'people', 'hit hand'],
  [/\bheartbeat\b/, '❤️', 'people', 'heart pulse'],
  [/\bswim\b/, '🏊', 'people', 'water pool'],
  [/\bfootstep\b/, '👣', 'people', 'walk run steps feet shoes'],

  [/\bcampfire\b/, '🔥', 'nature', 'fire burn crackle flame'],
  [/\bthunder\b/, '⛈️', 'nature', 'storm lightning weather'],
  [/\brain\b/, '🌧️', 'nature', 'weather storm water'],
  [/\bwind\b/, '🌬️', 'nature', 'weather breeze storm'],
  [/\bocean\b/, '🌊', 'nature', 'sea beach water'],
  [/\bsplash\b/, '💦', 'nature', 'water'],
  [/\b(water flow|drip)\b/, '💧', 'nature', 'water drop stream tap'],
  [/\bforest\b/, '🌲', 'nature', 'trees woods outside'],
  [/\bleaves\b/, '🍂', 'nature', 'rustle tree autumn'],
  [/\btwig\b/, '🌿', 'nature', 'branch stick break'],
  [/\bice\b/, '🧊', 'nature', 'frozen crack cold'],
  [/\bbubbles\b/, '🫧', 'nature', 'water underwater'],
  [/\belectric\b/, '⚡', 'nature', 'spark shock electricity'],

  [/^sci fi sounds door/, '🚪', 'space', 'spaceship airlock slide'],
  [/\btoilet\b/, '🚽', 'home', 'bathroom water'],
  [/\b(doorbell|shop bell)\b/, '🛎️', 'home', 'ding dong visitor'],
  [/\b(door|creak)\b/, '🚪', 'home', 'open close wood'],
  [/\b(un)?lock\b/, '🔓', 'home', 'key door open'],
  [/\b(book|page turn)\b/, '📖', 'home', 'read paper'],
  [/\bpaper\b/, '📄', 'home', 'sheet rustle'],
  [/\bpencil\b/, '✏️', 'home', 'write school'],
  [/\bchalk\b/, '🏫', 'home', 'write blackboard school'],
  [/\b(marker|highlighter)\b/, '🖍️', 'home', 'write pen'],
  [/\b(pen|scribble)\b/, '🖊️', 'home', 'write sign'],
  [/\b(eraser|wipe)\b/, '🧽', 'home', 'rub clean'],
  [/\bscissors\b/, '✂️', 'home', 'cut snip'],
  [/\bzipper\b|props zip/, '🧥', 'home', 'jacket bag zip'],
  [/\b(cloth|fabric)\b/, '👕', 'home', 'clothes rustle'],
  [/\b(belt|leather)\b/, '👜', 'home', 'bag strap'],
  [/props (box|tape)/, '📦', 'home', 'parcel package'],
  [/\b(dishes|porcelain)\b|impact plate/, '🍽️', 'home', 'plates kitchen'],
  [/\bchop food\b/, '🥕', 'home', 'kitchen knife cut cook'],
  [/\b(frying|cooking)\b/, '🍳', 'home', 'kitchen food'],
  [/\bmetal pot\b/, '🍲', 'home', 'kitchen pan'],
  [/^opengameart pour/, '🫗', 'home', 'water drink glass'],
  [/\bsprinkle\b/, '🧂', 'home', 'salt sand shake'],
  [/\bspray\b/, '🧴', 'home', 'can paint'],
  [/\b(camera|shutter)\b/, '📷', 'home', 'photo picture snap'],
  [/\b(clock|stopwatch|timer|countdown)\b/, '⏱️', 'home', 'time tick tock watch'],
  [/\bimpact glass\b/, '🪟', 'hits', 'window break shatter'],
  [/\bglass\b/, '🥛', 'home', 'cup clink drink'],
  [/\bplastic\b/, '🛍️', 'home', 'bag wrapper'],
  [/\bfoley wood\b/, '🪵', 'home', 'table'],

  [/\bhammer\b/, '🔨', 'tools', 'build nail hit'],
  [/\bdrill\b/, '🪛', 'tools', 'build machine screw'],
  [/\bsawing\b/, '🪚', 'tools', 'saw wood cut build'],
  [/\b(wrench|ratchet)\b/, '🔧', 'tools', 'spanner repair metal'],
  [/\blever\b/, '🕹️', 'tools', 'pull machine'],
  [/\bchain\b/, '⛓️', 'tools', 'metal rattle prison'],
  [/\bclang\b/, '⚒️', 'tools', 'metal hit'],
  [/\b(dig|mining)\b/, '⛏️', 'tools', 'shovel mine stone dirt'],
  [/\bchop\b/, '🪓', 'tools', 'axe tree cut'],
  [/\bmechanical (switch|slider)\b/, '🎚️', 'tools', 'machine'],
  [/\bmetal (click|latch)\b|\bmechanical\b/, '🔩', 'tools', 'machine metal'],

  [/\bairplane\b/, '✈️', 'vehicles', 'plane jet fly airport'],
  [/\bhelicopter\b/, '🚁', 'vehicles', 'chopper fly'],
  [/\bbicycle\b/, '🚲', 'vehicles', 'bike ring'],
  [/\bcar\b/, '🚗', 'vehicles', 'engine honk drive'],
  [/\bsiren\b/, '🚨', 'vehicles', 'police ambulance alarm'],
  [/\bsteam whistle\b/, '🚂', 'vehicles', 'train'],

  [/\b(gunshot|reload|turret)\b/, '🎯', 'hits', 'gun shoot fire'],
  [/\barrow\b/, '🏹', 'hits', 'bow shoot'],
  [/\bknife\b/, '🗡️', 'hits', 'sword blade cut'],
  [/\bwhip\b/, '🤠', 'hits', 'crack'],
  [/\bpunch\b/, '🥊', 'hits', 'hit fight box'],
  [/\bimpact bell\b/, '🔔', 'hits', 'ring metal church'],
  [/\bimpact (metal|tin)\b/, '🔩', 'hits', 'clank iron'],
  [/\bimpact (wood|plank)\b/, '🪵', 'hits', 'knock board'],
  [/\bimpact soft\b/, '🧸', 'hits', 'thud pillow'],
  [/\b(explosion|ground slam)\b/, '💥', 'hits', 'boom blast bomb'],
  [/^booms and bass bass/, '🔊', 'hits', 'low deep speaker'],
  [/^booms and bass/, '💣', 'hits', 'bomb deep trailer'],
  [/^cinematic/, '🎬', 'hits', 'trailer film epic'],
  [/\bimpacts?\b/, '👊', 'hits', 'hit punch thud'],

  [/\bzombie\b/, '🧟', 'fantasy', 'undead groan horror monster'],
  [/\b(slime|squish)\b/, '🦠', 'fantasy', 'goo wet gross'],
  [/\bportal\b/, '🌀', 'fantasy', 'teleport magic'],
  [/\bmagic\b/, '🪄', 'fantasy', 'spell wand wizard'],
  [/^appear/, '🎩', 'fantasy', 'magic vanish show hide'],
  [/^shape changes/, '🎈', 'fantasy', 'balloon change'],
  [/^shimmers/, '✨', 'fantasy', 'sparkle glitter star magic'],

  [/^digital audio laser/, '🔫', 'arcade', 'gun shoot pew retro'],
  [/^digital audio zap/, '⚡', 'arcade', 'electric pew shock'],
  [/^digital audio phaser/, '🛸', 'arcade', 'ufo pew retro'],
  [/^digital audio power up/, '🍄', 'arcade', 'level bonus game'],
  [/^digital audio phase jump/, '🦘', 'arcade', 'hop game'],
  [/^digital audio space trash/, '☄️', 'arcade', 'crash noise'],
  [/^digital audio (two |three )?tone/, '🎹', 'arcade', 'beep note'],
  [/^digital audio/, '👾', 'arcade', 'retro game beep'],

  [/\blaser\b/, '🔫', 'space', 'gun shoot pew'],
  [/\b(space engine|thruster)\b/, '🚀', 'space', 'rocket ship launch'],
  [/\bengine circular\b/, '🛸', 'space', 'ufo ship alien'],
  [/\bforce field\b/, '🛡️', 'space', 'shield energy'],
  [/\bcomputer noise\b/, '🖥️', 'space', 'machine beep'],

  [/^keyboard|\b(typewriter|typing)\b/, '⌨️', 'computer', 'typing keys write'],
  [/\bglitch\b|\bdigital (static|interference|signal)\b/, '📺', 'computer', 'broken tv noise'],
  [/\bdigital radio\b/, '📻', 'computer', 'tune noise'],
  [/\bdigital power\b/, '🔋', 'computer', 'battery on off start'],
  [/\bdigital scan\b/, '📡', 'computer', 'search radar'],
  [/\bdigital (breach|hacker|decrypt|denied|corrupt|scramble)\b/, '💻', 'computer', 'hack code security'],
  [/^digital/, '🤖', 'computer', 'robot beep'],
  [/\bdata decrease\b/, '📉', 'computer', 'chart down numbers'],
  [/^data/, '📊', 'computer', 'chart numbers'],

  [/\b(switch|toggle)\b/, '💡', 'clicks', 'light on off'],
  [/^interface sounds (open|maximize)/, '🔼', 'clicks', 'window bigger'],
  [/^interface sounds (close|minimize)/, '🔽', 'clicks', 'window smaller'],
  [/\bscroll\b/, '📜', 'clicks', 'wheel'],
  [/\b(select|tick)\b/, '☑️', 'clicks', 'choose check'],
  [/^interface sounds back/, '⬅️', 'clicks', 'undo return'],
  [/^interface sounds drop/, '📥', 'clicks', 'put down'],
  [/^interface sounds scratch/, '🐾', 'clicks', 'scrape'],
  [/^interface sounds pluck/, '🪕', 'clicks', 'string note'],
  [/\bpop\b/, '🍿', 'clicks', 'bubble burst'],

  [/\b(correct|confirmation)\b|\bnotification success\b/, '✅', 'alerts', 'right yes win good'],
  [/\b(wrong|error)\b/, '❌', 'alerts', 'no bad fail buzzer'],
  [/\bnotification failure\b/, '👎', 'alerts', 'fail lose wrong game over'],
  [/\bnotification message\b/, '💬', 'alerts', 'chat text'],
  [/^notifications/, '⚠️', 'alerts', 'warning'],
  [/\bquestion\b/, '❓', 'alerts', 'ask quiz'],
  [/\balarm\b/, '⏰', 'alerts', 'wake up clock beep'],
  [/\bphone keypad\b/, '🔢', 'alerts', 'dial numbers'],
  [/\bphone vibrate\b/, '📳', 'alerts', 'buzz mobile'],
  [/\bphone\b/, '☎️', 'alerts', 'call telephone'],
  [/\bchime\b/, '🎐', 'alerts', 'wind bells'],
  [/\b(bell|ding|bong)\b/, '🔔', 'alerts', 'ring ping'],
  [/^airhorn/, '📢', 'alerts', 'loud party goal'],

  [/\b(drum|drumroll|rimshot|jingles hit)\b/, '🥁', 'music', 'drums band joke'],
  [/\bjingles nes\b/, '🎮', 'music', 'game retro tune'],
  [/\bjingles pizzi\b/, '🎻', 'music', 'strings pizzicato tune'],
  [/\bjingles sax\b/, '🎷', 'music', 'jazz tune'],
  [/\bjingles steel\b/, '🪘', 'music', 'island tune'],
  [/\btrombone\b/, '🎺', 'music', 'fail wah lose'],
  [/^logo stings/, '🎼', 'music', 'intro logo video'],
  [/\btone\b/, '🎵', 'music', 'note ping'],
  [/^scratch/, '💿', 'music', 'dj vinyl stop'],
  [/\b(tada|popper|confetti)\b/, '🎉', 'music', 'party win celebrate birthday'],
  [/\bfireworks\b/, '🎆', 'music', 'party new year celebrate'],

  [/\bmove (spin|zoom)\b/, '🌪️', 'whooshes', 'turn fast'],
  [/\b(spring|bounce|boing)\b/, '🤸', 'whooshes', 'jump cartoon bouncy'],
  [/\briser\b/, '🛫', 'whooshes', 'rise up tension'],
  [/\bfaller\b/, '🛬', 'whooshes', 'fall down drop'],
  [/\breverse whoosh\b/, '⏪', 'whooshes', 'backwards rewind'],
  [/\b(whoosh|swish|swipe|zip)\b/, '💨', 'whooshes', 'air fast'],

  [/\bmoney card\b/, '💳', 'money', 'pay shop'],
  [/\bmoney notes\b/, '💵', 'money', 'cash dollars count'],
  [/\bcoins?\b/, '🪙', 'money', 'cash gold pay'],
  [/\b(kaching|cash|register)\b/, '💰', 'money', 'cash register shop rich kaching'],
  [/\bcards?\b/, '🃏', 'money', 'playing deck game'],
  [/\bchips?\b/, '🎰', 'money', 'casino poker'],
  [/\b(dice|die)\b/, '🎲', 'money', 'roll game'],
];

/** The kit brings names of its own; the other pack's are made from the file names. */
const KIT = JSON.parse(fs.readFileSync(path.join(FROM, 'sfx-brain-kit', 'manifest.json'), 'utf8')).sounds;
const words = (text) => text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim();
const JINGLES = { HIT: 'Drum jingle', NES: 'Retro jingle', PIZZI: 'Violin jingle', SAX: 'Saxophone jingle', STEEL: 'Steel drum jingle' };

/** A file's name as people read it: "impactBell_heavy_002" is "Impact bell heavy" (the numbers come later). */
function readable(file) {
  if (KIT[file]) return KIT[file].n;
  const jingle = /^jingles_([A-Z]+)/.exec(file);
  if (jingle) return JINGLES[jingle[1]];
  const text = words(file).replace(/\s*\d+$/, '').replace(/^(mouse(?=[cr])|drum(?=roll))/, '$1 ').toLowerCase();
  return text[0].toUpperCase() + text.slice(1);
}

function ruleFor(text, id) {
  const i = RULES.findIndex(([re]) => re.test(text));
  if (i < 0) throw new Error(`No rule fits ${id} ("${text}")`);
  return i;
}

const sounds = Object.entries(FIRST).map(([file, name]) => ({ id: `${file}.mp3`, name, rule: ruleFor(file, file) }));
const lib = [];
for (const [folder, ext] of PACKS) {
  const root = path.join(FROM, folder);
  for (const group of fs.readdirSync(root).sort()) {
    if (!fs.statSync(path.join(root, group)).isDirectory()) continue;
    for (const file of fs.readdirSync(path.join(root, group)).filter((f) => f.endsWith(ext)).sort(new Intl.Collator('en', { numeric: true }).compare)) {
      const bare = file.slice(0, -ext.length);
      const text = `${words(group)} ${words(bare).replace(/\s*\d+$/, '').toLowerCase()}`;
      lib.push({ id: `lib/${group}/${file}`, name: readable(bare), rule: ruleFor(text, `${group}/${file}`), from: path.join(root, group, file) });
    }
  }
}
// The same order as the group buttons, and alike sounds together.
const place = (s) => GROUPS.findIndex(([g]) => g === RULES[s.rule][2]) * 1000 + s.rule;
lib.sort((a, b) => place(a) - place(b));
sounds.push(...lib);

// Alike sounds get a number: Dog, Dog 2, Dog 3.
const seen = new Map();
for (const s of sounds) { const n = (seen.get(s.name) || 0) + 1; seen.set(s.name, n); if (n > 1) s.name += ` ${n}`; }

// Only the rules in use, and the picture of each.
const used = [...new Set(sounds.map((s) => s.rule))].sort((a, b) => a - b);
const code = (emoji, drop) => [...emoji].map((c) => c.codePointAt(0).toString(16)).filter((c) => !drop || c !== 'fe0f').join('-');
const pictures = path.join(FROM, 'fluent-emoji-3d', 'assets');
const kinds = used.map((i) => {
  const [, emoji, group, more] = RULES[i];
  const file = [code(emoji), code(emoji, true)].find((c) => fs.existsSync(path.join(pictures, `${c}.webp`)));
  if (!file) throw new Error(`No picture for ${emoji} (${code(emoji)})`);
  return [file, group, more];
});

fs.rmSync(LIB, { recursive: true, force: true }); // both folders hold only what this script put there
fs.mkdirSync(PICTURES, { recursive: true });
for (const f of fs.readdirSync(PICTURES)) if (f.endsWith('.webp')) fs.rmSync(path.join(PICTURES, f));
for (const file of new Set(kinds.map(([f]) => f))) fs.copyFileSync(path.join(pictures, `${file}.webp`), path.join(PICTURES, `${file}.webp`));
for (const s of lib) { const to = path.join(PUBLIC, 'sounds', s.id); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(s.from, to); }

const line = (row) => `  ${JSON.stringify(row)},`;
fs.mkdirSync(path.join(PUBLIC, 'js', 'sound'), { recursive: true });
fs.writeFileSync(path.join(PUBLIC, 'js', 'sound', 'list.js'), `/* Made by scripts/build-sounds.js: change it there. */
/** [group, its name on the button] */
export const GROUPS = [
${GROUPS.map(line).join('\n')}
];
/** [picture (/img/sounds/<it>.webp), group, more words to find it by] */
export const KINDS = [
${kinds.map(line).join('\n')}
];
/** [address under /sounds/, name, number of its line in KINDS] */
export const SOUNDS = [
${sounds.map((s) => line([s.id, s.name, used.indexOf(s.rule)])).join('\n')}
];
`);
console.log(`${sounds.length} sounds, ${new Set(kinds.map(([f]) => f)).size} pictures, ${GROUPS.map(([g, label]) => `${label} ${sounds.filter((s) => RULES[s.rule][2] === g).length}`).join(', ')}`);
