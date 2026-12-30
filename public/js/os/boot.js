/* Boot screen. Every line shown here reflects a real startup step that actually ran, including real failures. */
import { h, mount, sleep, motionOn } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { bootMark } from '../core/brand.js';

export class BootScreen {
  /** @param {{animate?: boolean, hint?: boolean}} o hint: Esc, F2 or the button at the bottom asks for the startup console */
  constructor(root, { animate = true, hint = false } = {}) {
    this.animate = animate;
    this.steps = [];
    this.wantsConsole = false;
    this.bar = h('div', { class: 'boot-bar' }, h('span'));
    this.list = h('ul', { class: 'boot-steps', 'aria-live': 'polite' });
    this.actions = h('div', { class: 'boot-actions', hidden: true });
    this.hint = hint ? h('button', { class: 'boot-hint', type: 'button', onclick: () => this.askConsole() }, icon('terminal'), h('span', {}, 'Startup console'), h('kbd', {}, 'Esc')) : null;
    this.el = h('div', { class: `boot ${animate ? 'animate' : ''}` }, h('div', { class: 'boot-logo' }, bootMark(96)), h('div', { class: 'boot-title' }, 'AWprox ', h('b', {}, 'OS')), this.bar, this.list, this.actions, this.hint);
    root.replaceChildren(this.el);
    this.onKey = (e) => { if (hint && (e.key === 'Escape' || e.key === 'F2')) { e.preventDefault(); this.askConsole(); } };
    document.addEventListener('keydown', this.onKey, true);
  }

  askConsole() {
    this.wantsConsole = true;
    this.hint.disabled = true;
    this.hint.children[1].textContent = 'Opening the startup console';
  }

  setProgress(p) { this.bar.firstChild.style.width = `${Math.round(p * 100)}%`; }

  /** The step that runs now, and above it those that had a problem (os-boot.css hides the ones that went well). */
  render() {
    mount(this.list, this.steps.map((s) => h('li', { class: s.state }, s.state === 'run' ? null : icon(s.state === 'ok' ? 'check' : s.state === 'warn' ? 'alert' : 'x'), h('span', {}, s.label), s.detail ? h('span', { class: 'boot-detail' }, s.detail) : null)));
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
      if (this.animate && !this.wantsConsole) await sleep(120);
    }
    return { results, failed };
  }

  /** Shows buttons and resolves with the chosen id. */
  choose(message, buttons) {
    if (this.hint) this.hint.hidden = true;
    return new Promise((resolve) => {
      this.actions.hidden = false;
      mount(this.actions, h('p', { class: 'boot-msg' }, message), h('div', { class: 'row', style: { justifyContent: 'center', flexWrap: 'wrap' } }, buttons.map((b) => h('button', { class: `btn ${b.primary ? 'btn-primary' : ''}`, type: 'button', onclick: () => resolve(b.id) }, b.label))));
      this.actions.querySelector('.btn-primary')?.focus();
    });
  }

  stopListening() { document.removeEventListener('keydown', this.onKey, true); }

  /** Goes away before another full screen takes its place. */
  async fadeOut() {
    this.stopListening();
    this.el.classList.add('out');
    if (motionOn()) await sleep(280);
  }
}
