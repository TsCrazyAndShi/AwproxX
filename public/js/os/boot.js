/* Boot screen. Every line shown here reflects a real startup step that actually ran, including real failures. */
import { h, mount, sleep } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { logoEl } from '../core/brand.js';

export class BootScreen {
  constructor(root, { animate = true } = {}) {
    this.root = root;
    this.animate = animate;
    this.steps = [];
    this.title = h('div', { class: 'boot-title' }, 'AWprox ', h('b', {}, 'OS'));
    this.bar = h('div', { class: 'boot-bar' }, h('span'));
    this.list = h('ul', { class: 'boot-steps' });
    this.actions = h('div', { class: 'boot-actions', hidden: true });
    this.el = h('div', { class: `boot ${animate ? 'animate' : ''}` }, h('div', { class: 'boot-logo' }, h('span', { class: 'boot-ring' }), h('span', { class: 'boot-ring r2' }), logoEl(84)), this.title, this.bar, this.list, this.actions);
    root.replaceChildren(this.el);
  }

  setProgress(p) { this.bar.firstChild.style.width = `${Math.round(p * 100)}%`; }

  render() {
    mount(this.list, this.steps.map((s) => h('li', { class: s.state }, s.state === 'run' ? h('span', { class: 'spinner' }) : icon(s.state === 'ok' ? 'check' : s.state === 'warn' ? 'alert' : 'x'), h('span', { class: 'grow' }, s.label), s.detail ? h('span', { class: 'dim boot-detail' }, s.detail) : null)));
  }

  /**
   * Runs the steps in order. Each step is { label, run(): Promise<string|void>, optional? }.
   * Returns { results, failed } so the caller can offer recovery when something that matters failed.
   */
  async run(steps) {
    const results = [];
    let failed = false;
    for (let i = 0; i < steps.length; i++) {
      const s = { label: steps[i].label, state: 'run', detail: '' };
      this.steps.push(s);
      this.render();
      const t0 = performance.now();
      try {
        const out = await steps[i].run();
        if (out && typeof out === 'object') { s.state = out.warn ? 'warn' : 'ok'; s.detail = out.detail || ''; } else { s.state = 'ok'; s.detail = out || ''; }
      } catch (err) {
        s.state = steps[i].optional ? 'warn' : 'fail';
        s.detail = err.message || String(err);
        if (!steps[i].optional) failed = true;
      }
      results.push({ label: s.label, state: s.state, detail: s.detail, ms: Math.round(performance.now() - t0) });
      this.setProgress((i + 1) / steps.length);
      this.render();
      if (this.animate) await sleep(140);
    }
    return { results, failed };
  }

  /** Shows buttons and resolves with the chosen id. */
  choose(message, buttons) {
    return new Promise((resolve) => {
      this.actions.hidden = false;
      mount(this.actions, h('p', { class: 'boot-msg' }, message), h('div', { class: 'row', style: { justifyContent: 'center', flexWrap: 'wrap' } }, buttons.map((b) => h('button', { class: `btn ${b.primary ? 'btn-primary' : ''}`, type: 'button', onclick: () => resolve(b.id) }, b.label))));
    });
  }

  async fadeOut() {
    this.el.classList.add('out');
    await sleep(320);
  }
}
