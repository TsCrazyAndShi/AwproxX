/* Say Hello: greetings from around the world, with a pronunciation guide and a matching quiz. */
import { h, mount as put } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { canSpeak, sample, shuffle, speak } from '../util.js';

const G = [
  ['English', 'Hello', 'heh-LOH', 'en-US'], ['Spanish', 'Hola', 'OH-lah', 'es-ES'], ['French', 'Bonjour', 'bohn-ZHOOR', 'fr-FR'],
  ['German', 'Hallo', 'HAH-loh', 'de-DE'], ['Italian', 'Ciao', 'CHOW', 'it-IT'], ['Portuguese', 'Olá', 'oh-LAH', 'pt-BR'],
  ['Japanese', 'こんにちは', 'kohn-nee-chee-wah', 'ja-JP'], ['Mandarin Chinese', '你好', 'nee how', 'zh-CN'], ['Korean', '안녕하세요', 'ahn-nyung-hah-seh-yo', 'ko-KR'],
  ['Arabic', 'مرحبا', 'MAR-hah-bah', 'ar-SA'], ['Hindi', 'नमस्ते', 'nuh-muh-STAY', 'hi-IN'], ['Swahili', 'Jambo', 'JAHM-boh', 'sw-KE'],
  ['Russian', 'Привет', 'pree-VYET', 'ru-RU'], ['Turkish', 'Merhaba', 'MEHR-hah-bah', 'tr-TR'], ['Greek', 'Γεια σου', 'YAH-soo', 'el-GR'],
  ['Hebrew', 'שלום', 'shah-LOHM', 'he-IL'], ['Vietnamese', 'Xin chào', 'sin CHOW', 'vi-VN'], ['Swedish', 'Hej', 'HAY', 'sv-SE'],
  ['Hawaiian', 'Aloha', 'ah-LOH-hah', ''], ['Māori', 'Kia ora', 'kee-ah OR-ah', ''],
];

const hasVoice = (code) => code && canSpeak() && speechSynthesis.getVoices().some((v) => v.lang?.toLowerCase().startsWith(code.slice(0, 2).toLowerCase()));

export default function mountActivity(host, ctx) {
  let game = null;
  const body = h('div', { class: 'hello' });
  const tabs = h('div', { class: 'tool-row', role: 'group', 'aria-label': 'Mode' });
  const note = h('p', { class: 'fine center', 'aria-live': 'polite' });
  const learn = () => {
    game?.destroy(); game = null; note.textContent = '';
    put(body, h('div', { class: 'grid grid-4 hello-grid' }, G.map(([lang, word, say, code]) => h('div', { class: 'card hello-card' },
      h('div', { class: 'hello-lang' }, lang), h('div', { class: 'hello-word', lang: code ? code.slice(0, 2) : undefined }, word), h('div', { class: 'dim' }, say),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => {
        if (!canSpeak()) { note.textContent = 'Your browser cannot read aloud, so use the pronunciation guide.'; return; }
        if (code && hasVoice(code)) { note.textContent = ''; speak(word, { lang: code }); } else note.textContent = `This device has no ${lang} voice. Try the pronunciation guide: "${say}".`;
      } }, '🔊 Hear it')))));
  };
  const quiz = () => {
    note.textContent = '';
    const pool = G.filter(([, w], i) => G.findIndex(([, x]) => x === w) === i);
    game = runRounds(put(body), ctx, { total: 10, next() {
      const [lang, word, say] = sample(pool, 1)[0];
      return { prompt: `Which language says "${word}"?`, hint: `It sounds like "${say}".`, choices: shuffle([lang, ...sample(pool.filter((p) => p[0] !== lang).map((p) => p[0]), 3)]).map((l) => ({ label: l, value: l })), answer: lang, explain: `"${word}" is hello in ${lang}.` };
    } });
  };
  const btn = (label, fn) => h('button', { class: 'btn', type: 'button', onclick: fn }, label);
  put(host, tabs, body, note);
  put(tabs, btn('Learn greetings', learn), btn('Take the quiz', quiz));
  learn();
  return { destroy() { game?.destroy(); } };
}
