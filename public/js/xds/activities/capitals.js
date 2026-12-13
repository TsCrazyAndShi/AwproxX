/* World Capitals: match countries and capital cities (Grades 3-12). */
import { h, mount } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { pick, sample, shuffle } from '../util.js';
import { PLACES, CONTINENTS, FAMOUS } from '../capitals-data.js';

export default function mountActivity(host, ctx) {
  let game = null; let cont = 'All';
  const area = h('div');
  const start = () => {
    game?.destroy();
    let pool = ctx.band === '35' ? PLACES.filter((p) => FAMOUS.has(p.country)) : PLACES;
    if (cont !== 'All') pool = pool.filter((p) => p.continent === cont);
    if (pool.length < 5) pool = PLACES;
    game = runRounds(mount(area), ctx, { total: 10, next() {
      const p = pick(pool);
      const near = PLACES.filter((x) => x.continent === p.continent && x.country !== p.country);
      const reverse = ctx.band !== '35' && Math.random() < 0.4;
      if (reverse) return { prompt: `${p.capital} is the capital of which country?`, choices: shuffle([p.country, ...sample(near, 3).map((x) => x.country)]).map((c) => ({ label: c, value: c })), answer: p.country, explain: `${p.capital} is the capital of ${p.country}, in ${p.continent}.` };
      return { prompt: `What is the capital of ${p.country}?`, choices: shuffle([p.capital, ...sample(near, 3).map((x) => x.capital)]).map((c) => ({ label: c, value: c })), answer: p.capital, explain: `${p.country} is in ${p.continent}. Its capital is ${p.capital}.` };
    } });
  };
  const sel = h('select', { id: 'cap-cont', onchange: (e) => { cont = e.target.value; start(); } }, ['All', ...CONTINENTS].map((c) => h('option', { value: c }, c === 'All' ? 'All continents' : c)));
  mount(host, h('div', { class: 'tool-row' }, h('label', { for: 'cap-cont' }, 'Region:'), sel), area);
  start();
  return { destroy() { game?.destroy(); } };
}
