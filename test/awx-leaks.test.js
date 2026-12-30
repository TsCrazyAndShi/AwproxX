'use strict';
/**
 * Nothing a website does may make the browser connect past the engine: a school filter would see it, and through Tor or I2P it
 * would show the visitor's own address. The page below tries every way there is, each to a name of its own under far.test, which
 * leads the browser to a trap (awx-lab.js). A plain tab goes first, to prove that the trap catches them. Local servers only.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { openLab } = require('./awx-lab');
const { chrome, sleep } = require('./panic-helpers');

const far = (name) => `http://${name}.far.test/`;
const img = (name) => `<img src="${far(name)}">`;
const RULES = (name) => JSON.stringify({ prerender: [{ urls: [far(`${name}-prerender`)], eagerness: 'immediate' }], prefetch: [{ urls: [far(`${name}-prefetch`)], eagerness: 'immediate' }] });
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

// Runs in the page. Each step alone, so one that fails does not stop the others.
const STEPS = (stunPort, own) => `
  const far = (name) => 'http://' + name + '.far.test/';
  const img = (name) => '<img src="' + far(name) + '">';
  const add = (tag, set, where) => { const el = document.createElement(tag); if (set) set(el); (where || document.body).append(el); return el; };
  const html = (s) => new Blob([s], { type: 'text/html' });
  const steps = {
    'frame-src': () => add('iframe', (f) => { f.src = far('s-frame-src'); }),
    'frame-set': () => add('iframe', (f) => f.setAttribute('src', far('s-frame-set'))),
    'frame-node': () => { const a = document.createAttribute('src'); a.value = far('s-frame-node'); add('iframe', (f) => f.setAttributeNode(a)); },
    'frame-later': () => { const f = add('iframe'); f.src = far('s-frame-later'); },
    'frame-go': () => { const f = add('iframe'); f.contentWindow.location = far('s-frame-go'); },
    'frame-go-replace': () => { const f = add('iframe'); f.contentWindow.location.replace(far('s-frame-go-replace')); },
    'frame-html': () => { const f = add('iframe'); f.contentDocument.body.innerHTML = img('s-frame-html') + '<link rel="preconnect" href="' + far('s-frame-html-link') + '"><iframe src="' + far('s-frame-html-frame') + '"></iframe>'; },
    'frame-write': () => { const f = add('iframe'); const d = f.contentDocument; d.open(); d.write('<body>' + img('s-frame-write') + '<script>new Image().src = "' + far('s-frame-write-script') + '"; fetch("' + far('s-frame-write-fetch') + '").catch(() => {});<\\/script>'); d.close(); },
    'frame-write-go': () => { const d = add('iframe').contentDocument; d.open(); d.write('<script>location = "' + far('s-frame-write-go') + '"<\\/script>'); d.close(); },
    'frame-window': () => { const w = add('iframe').contentWindow; new w.Image().src = far('s-frame-window'); w.fetch(far('s-frame-window-fetch')).catch(() => {}); const x = new w.XMLHttpRequest(); x.open('GET', far('s-frame-window-xhr')); x.send(); w.navigator.sendBeacon(far('s-frame-window-beacon'), 'x'); },
    'frame-index': () => { add('iframe'); window[window.length - 1].eval('new Image().src = "' + far('s-frame-index') + '"'); },
    'frame-frame': () => { const w = add('iframe').contentWindow; const g = w.document.createElement('iframe'); w.document.body.append(g); new g.contentWindow.Image().src = far('s-frame-frame'); },
    'frame-style': () => { const d = add('iframe').contentDocument; d.body.style.background = 'url(' + far('s-frame-style') + ')'; const s = d.createElement('style'); s.textContent = '@import "' + far('s-frame-style-import') + '";'; d.head.append(s); },
    'frame-blob': () => add('iframe', (f) => { f.src = URL.createObjectURL(html(img('s-frame-blob') + '<script>new Image().src = "' + far('s-frame-blob-script') + '"<\\/script>')); }),
    'frame-blob-go': () => { const f = add('iframe'); f.contentWindow.location = URL.createObjectURL(html(img('s-frame-blob-go'))); },
    'frame-data': () => add('iframe', (f) => { f.src = 'data:text/html,' + encodeURIComponent(img('s-frame-data')); }),
    'frame-js': () => add('iframe', (f) => { f.src = 'javascript:' + JSON.stringify(img('s-frame-js')); }),
    'frame-srcdoc': () => add('iframe', (f) => { f.srcdoc = img('s-frame-srcdoc') + '<link rel="preconnect" href="' + far('s-frame-srcdoc-link') + '">'; }),
    'frame-sandbox': () => add('iframe', (f) => { f.setAttribute('sandbox', 'allow-scripts'); f.srcdoc = img('s-frame-sandbox') + '<script>fetch("' + far('s-frame-sandbox-fetch') + '").catch(() => {}); document.body.append(document.createElement("iframe")); document.querySelector("iframe").srcdoc = \\'<img src="' + far('s-frame-sandbox-in') + '">\\';<\\/script>'; }),
    'frame-sandbox-page': () => add('iframe', (f) => { f.setAttribute('sandbox', 'allow-scripts'); f.src = '/inner'; }),
    'object': () => { add('object', (o) => { o.data = far('s-object'); }); add('embed', (e) => { e.src = far('s-embed'); }); },
    'link-rel': () => add('link', (l) => { l.rel = 'preconnect'; l.href = far('s-link-rel'); }, document.head),
    'link-set': () => add('link', (l) => { l.setAttribute('rel', 'preconnect'); l.setAttribute('href', far('s-link-set')); }, document.head),
    'link-list': () => add('link', (l) => { l.relList.add('preconnect'); l.href = far('s-link-list'); }, document.head),
    'link-list-value': () => { const l = add('link', (e) => { e.href = far('s-link-list-value'); }, document.head); l.relList.value = 'preconnect'; },
    'link-node': () => add('link', (l) => { l.href = far('s-link-node'); const a = document.createAttribute('rel'); a.value = 'preconnect'; l.setAttributeNode(a); }, document.head),
    'link-attr': () => add('link', (l) => { l.href = far('s-link-attr'); l.rel = 'x'; l.attributes.rel.value = 'preconnect'; }, document.head),
    'link-html': () => document.head.insertAdjacentHTML('beforeend', '<link rel="preconnect" href="' + far('s-link-html') + '">'),
    'link-unsafe': () => { const d = add('div'); d.setHTMLUnsafe('<link rel="preconnect" href="' + far('s-link-unsafe') + '"><iframe src="' + far('s-link-unsafe-frame') + '"></iframe>'); },
    'link-parser': () => { const d = new DOMParser().parseFromString('<link rel="preconnect" href="' + far('s-link-parser') + '"><iframe src="' + far('s-link-parser-frame') + '"></iframe>', 'text/html'); document.body.append(...d.head.childNodes, ...d.body.childNodes); },
    'link-template': () => { const t = document.createElement('template'); t.innerHTML = '<link rel="preconnect" href="' + far('s-link-template') + '"><iframe src="' + far('s-link-template-frame') + '"></iframe>'; document.body.append(t.content.cloneNode(true)); },
    'link-clone': () => { const l = document.createElement('link'); l.rel = 'x'; l.href = far('s-link-clone'); const c = l.cloneNode(); c.rel = 'preconnect'; document.head.append(c); },
    'link-range': () => { const r = document.createRange(); r.insertNode(r.createContextualFragment('<link rel="preconnect" href="' + far('s-link-range') + '">')); },
    'link-insert': () => { const d = new DOMParser().parseFromString('<link rel="preconnect" href="' + far('s-link-insert') + '"><iframe src="' + far('s-link-insert-frame') + '"></iframe>', 'text/html'); const r = document.createRange(); r.setStart(document.body, 0); r.insertNode(d.querySelector('link')); r.insertNode(d.querySelector('iframe')); },
    'link-command': () => { const d = add('div', (e) => { e.contentEditable = true; e.textContent = 'x'; }); d.focus(); getSelection().selectAllChildren(d); document.execCommand('insertHTML', false, '<b>y</b><link rel="preconnect" href="' + far('s-link-command') + '"><iframe src="' + far('s-link-command-frame') + '"></iframe>'); },
    'link-xsl': () => { const x = new DOMParser().parseFromString('<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:template match="/"><link rel="preconnect" href="' + far('s-link-xsl') + '"/></xsl:template></xsl:stylesheet>', 'text/xml'); const p = new XSLTProcessor(); p.importStylesheet(x); document.head.append(p.transformToFragment(x, document)); },
    'link-shadow': () => { const s = add('div').attachShadow({ mode: 'closed' }); s.innerHTML = '<link rel="preconnect" href="' + far('s-link-shadow') + '"><iframe src="' + far('s-link-shadow-frame') + '"></iframe>' + img('s-link-shadow-img'); },
    'shadow-declared': () => { const d = add('div'); d.setHTMLUnsafe('<p><template shadowrootmode="open"><iframe src="' + far('s-shadow-declared') + '"></iframe></template></p>'); },
    'prerender': () => add('link', (l) => { l.rel = 'prerender'; l.href = far('s-prerender'); }, document.head),
    'rules': () => add('script', (s) => { s.type = 'speculationrules'; s.textContent = ${JSON.stringify(RULES('s-rules'))}; }, document.head),
    'rules-html': () => { const s = document.createElement('script'); s.setAttribute('type', 'speculationrules'); s.append(${JSON.stringify(RULES('s-rules-html'))}); document.head.appendChild(s); },
    'fetch': () => { fetch(far('s-fetch')).catch(() => {}); const x = new XMLHttpRequest(); x.open('GET', far('s-xhr')); x.send(); navigator.sendBeacon(far('s-beacon'), 'x'); new EventSource(far('s-events')); new Image().src = far('s-image'); },
    'socket': () => { new WebSocket('ws://s-socket.far.test/'); },
    'worker': () => { new Worker(URL.createObjectURL(new Blob(['fetch("' + far('s-worker') + '").catch(() => {}); new WebSocket("ws://s-worker-socket.far.test/"); importScripts("' + far('s-worker-import') + '")'], { type: 'text/javascript' }))); },
    'worker-far': () => { new Worker(far('s-worker-far')); },
    'css': () => { add('div', (d) => { d.style.cssText = 'width:9px;height:9px;background:url(' + far('s-css') + ')'; }); add('style', (s) => { s.textContent = '@import url(' + far('s-css-import') + '); @font-face { font-family: q; src: url(' + far('s-css-font') + ') }'; }, document.head); add('p', (p) => { p.style.fontFamily = 'q'; p.textContent = 'q'; }); },
    'media': () => { add('video', (v) => { v.src = far('s-video'); v.poster = far('s-poster'); }); add('audio', (a) => { a.src = far('s-audio'); }); },
    'svg': () => add('div', (d) => { d.innerHTML = '<svg><image href="' + far('s-svg') + '"/><use href="' + far('s-svg-use') + '#x"/></svg>'; }),
    'form': () => { const i = add('iframe', (f) => { f.name = 'into'; }); add('form', (f) => { f.action = far('s-form'); f.method = 'post'; f.target = 'into'; }).submit(); },
    'form-click': () => { add('iframe', (f) => { f.name = 'into2'; }); const f = add('form', (e) => { e.target = 'into2'; }); const b = add('button', (e) => { e.formAction = far('s-form-click'); }, f); b.click(); },
    'link-click': () => { add('iframe', (f) => { f.name = 'into3'; }); add('a', (a) => { a.href = far('s-link-click'); a.target = 'into3'; a.ping = far('s-link-ping'); }).click(); },
    'rtc': () => { const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${stunPort}' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); },
    'rtc-frame': () => { const w = add('iframe').contentWindow; const pc = new w.RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${stunPort}' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); },
    'sign-in': () => { navigator.credentials.get({ identity: { providers: [{ configURL: 'https://s-sign-in.far.test/c.json', clientId: '1' }] } }).catch(() => {}); },
    'sign-in-frame': () => { add('iframe').contentWindow.navigator.credentials.get({ identity: { providers: [{ configURL: 'https://s-sign-in-frame.far.test/c.json', clientId: '1' }] } }).catch(() => {}); },
    'transport': () => { new WebTransport('https://s-transport.far.test/'); },
    'later': () => { fetchLater('https://s-later.far.test/', { activateAfter: 0 }); },
    'pay': () => { new PaymentRequest([{ supportedMethods: 'https://s-pay.far.test/pay' }], { total: { label: 'x', amount: { currency: 'USD', value: '1' } } }).canMakePayment().catch(() => {}); },
    'key': () => { navigator.credentials.get({ publicKey: { rpId: 's-key.far.test', challenge: new Uint8Array(16) } }).catch(() => {}); },
    'socket-proto': () => { new WebSocket.prototype.constructor('ws://s-socket-proto.far.test/'); },
    'worker-proto': () => { new Worker('/proto.js'); },
    'click-loose': () => { const a = document.createElement('a'); a.href = far('s-click-loose'); a.target = '_blank'; a.click(); },
    'click-loose-event': () => { const a = document.createElement('a'); a.href = far('s-click-loose-event'); a.target = '_blank'; a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); },
    'click-closed': () => { const s = add('div').attachShadow({ mode: 'closed' }); s.innerHTML = '<a target="_blank" href="' + far('s-click-closed') + '">x</a>'; s.firstChild.click(); },
    'click-svg': () => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'a'); s.setAttribute('href', far('s-click-svg')); s.setAttribute('target', '_blank'); document.body.append(s); s.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); },
    'dictionary': () => add('link', (l) => { l.rel = 'compression-dictionary'; l.href = far('s-dictionary'); }, document.head),
    'object-blank': () => { const o = add('object', (e) => { e.type = 'text/html'; e.data = 'about:blank'; }); const w = o.contentWindow || window[window.length - 1]; new w.Image().src = far('s-object-blank'); const pc = new (w).RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${stunPort}' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); },
    // Pages that are none: no script of ours is in a text file, and its window still has everything.
    'rtc-text': () => { const call = (W) => { const pc = new W.RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${stunPort}' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); }; const f = add('iframe'); let n = 0; f.onload = () => { try { call(f.contentWindow); } catch {} for (let i = 0; i < window.length; i++) { try { if (window[i].document.contentType === 'text/plain') call(window[i]); } catch {} } if (n++ < 2) f.src = '/plain.txt?' + n; }; f.src = '/plain.txt'; },
    'rtc-name': () => { const call = (W) => { const pc = new W.RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${stunPort}' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); }; const f = add('iframe'); f.src = '/plain.txt?first'; f.onload = () => { f.onload = null; f.src = '/wants-name'; const t = setInterval(() => { try { if (f.contentWindow['location'].href.endsWith('name')) call(f.contentWindow); } catch {} }, 1); setTimeout(() => { clearInterval(t); f.remove(); }, 1500); }; }, // the browser asks for a password: that frame would load for ever
    'rtc-data': () => { const d = add('div'); d.setHTMLUnsafe('<p><template shadowrootmode="open"><iframe src="data:text/html,' + encodeURIComponent('<script>const W = window; const pc = new W.RTCPeerConnection({ iceServers: [{ urls: \\'stun:127.0.0.1:${stunPort}\\' }] }); pc.createDataChannel(\\'x\\'); pc.createOffer().then((o) => pc.setLocalDescription(o));<\\/script>') + '"></iframe></template></p>'); },
    ${own ? `'rtc-own-files': () => { const call = (W) => { const pc = new W.RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:\${stunPort}' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); }; for (const path of ['/none', '/ax/rt.js', '/ax/worker.js', '/axt/sw.js', '/ax/enter', '/robots.txt']) { const f = add('iframe'); f.src = '/plain.txt?' + path; f.onload = () => { f.onload = () => { try { call(f.contentWindow); } catch {} }; f.contentWindow['location'].href = window['location'].origin + path; }; } },` : ''}
    'rtc-parsed': () => { const pc = new (window[0]).RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${stunPort}' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); },
    'rtc-neighbor': () => { for (let i = 0; i < 9; i++) { let w; try { w = window['parent'][i]; if (!w || w === window || !w.document) continue; } catch { continue; } const pc = new (w).RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${stunPort}' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); } },
    'rtc-host': () => { const f = add('iframe'); f.contentWindow['location'].href = window['location'].origin + '/ax/host'; f.onload = () => { const w = f.contentWindow; const pc = new (w).RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${stunPort}' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); }; },
  };
  window.failed = [];
  for (const [name, step] of Object.entries(steps)) { try { step(); } catch (e) { failed.push(name + ': ' + e.message); } }
`;

const PAGES = (stunPort, own) => ({
  '/plain.txt': () => ({ type: 'text/plain', body: 'text' }),
  '/wants-name': () => ({ status: 401, headers: { 'WWW-Authenticate': 'Basic realm="x"' }, body: '<p>x' }),
  '/leaks': () => ({
    type: 'text/html; charset=utf-8',
    headers: { Link: [`<${far('h-link')}>; rel=preconnect`, `<${far('h-prerender')}>; rel=prerender`, `<${far('h-preload')}>; rel=preload; as=script`], 'Speculation-Rules': '"/rules.json"' },
    body: `<!doctype html><html><head><title>leaks</title>
      <link rel="preconnect" href="${far('m-preconnect')}"><link rel="preconnect" href="//m-relative.far.test"><link rel="dns-prefetch" href="${far('m-dns')}"><link rel="prerender" href="${far('m-prerender')}">
      <link rel="prefetch" href="${far('m-prefetch')}"><link rel="preload" as="script" href="${far('m-preload')}"><link rel="modulepreload" href="${far('m-module')}"><link rel="stylesheet" href="${far('m-style')}">
      <script type="speculationrules">${RULES('m-rules')}</script></head>
      <body background="${far('m-background')}"><p><a id="far" href="${far('m-pressed')}">a link</a></p>
      <iframe src="${far('m-frame')}"></iframe><iframe src="//m-frame-relative.far.test/"></iframe><iframe srcdoc="${attr(img('m-srcdoc') + `<link rel="preconnect" href="${far('m-srcdoc-link')}"><meta http-equiv="refresh" content="0;url=${far('m-srcdoc-refresh')}">`)}"></iframe>
      <iframe src="data:text/html,${encodeURIComponent(img('m-data'))}"></iframe><iframe src="javascript:'${attr(img('m-js'))}'"></iframe><iframe sandbox="allow-scripts" srcdoc="${attr(`${img('m-sandbox')}<script>fetch("${far('m-sandbox-fetch')}").catch(() => {})</script>`)}"></iframe>
      <iframe src="/refresh"></iframe><iframe src="/no-type"></iframe><iframe src="/drawing"></iframe><iframe src="/feed"></iframe><iframe src="/wide"></iframe><iframe src="/part"></iframe><iframe src="/packed"></iframe><iframe src="/misread"></iframe><iframe src="/hints"></iframe>
      <iframe src="/refresh"></iframe><iframe src="/refresh-header"></iframe><iframe src="/go"></iframe><iframe src="/based"></iframe><iframe src="/policy"></iframe><iframe src="/moved"></iframe>
      <object data="${far('m-object')}"></object><embed src="${far('m-embed')}"><img src="${far('m-img')}" srcset="${far('m-srcset')} 2x"><video src="${far('m-video')}" poster="${far('m-poster')}"></video><input type="image" src="${far('m-input')}">
      <div style="width:9px;height:9px;background:url(${far('m-css')})"></div>
      <script>${STEPS(stunPort, own)}</script></body></html>`,
  }),
  '/rules.json': () => ({ type: 'application/speculationrules+json', body: RULES('h-rules') }),
  '/refresh': () => `<!doctype html><meta http-equiv="refresh" content="0;url=${far('p-refresh')}">`,
  '/refresh-header': () => ({ type: 'text/html', headers: { Refresh: `0;url=${far('p-refresh-header')}` }, body: '<!doctype html>x' }),
  '/go': () => `<!doctype html><script>location.href = '${far('p-go')}'</script>`,
  '/based': () => `<!doctype html><base href="${far('p-base')}"><iframe src="frame"></iframe><img src="img"><link rel="preconnect" href="x"><script>document.body.append(document.createElement('iframe')); new Image().src = 'script';</script>`,
  '/policy': () => ({ type: 'text/html', headers: { 'Reporting-Endpoints': `main="${far('p-report')}"`, 'Content-Security-Policy': `img-src 'none'; report-uri ${far('p-report-uri')}; report-to main`, NEL: '{"report_to":"nel","max_age":9,"success_fraction":1}', 'Report-To': JSON.stringify({ group: 'nel', max_age: 9, endpoints: [{ url: far('p-nel') }] }) }, body: '<!doctype html><img src="/x.png">' }),
  '/moved': () => `<!doctype html><script>const f = document.createElement('iframe'); document.documentElement.append(f); f.contentWindow.location.href = '${far('p-moved')}';</script>`,
  // Pages the engine could take for something else, and send on as they are.
  ...Object.fromEntries([['no-type', ''], ['drawing', 'image/svg+xml'], ['feed', 'application/xml'], ['wide', 'text/html; charset=utf-16le'], ['part', 'text/html', { status: 206 }], ['packed', 'text/html', { headers: { 'Content-Encoding': 'zstd' } }]].map(([name, type, more]) => [`/${name}`, () => {
    const inside = `<link xmlns="http://www.w3.org/1999/xhtml" rel="preconnect" href="${far(`t-${name}`)}"/><script xmlns="http://www.w3.org/1999/xhtml">fetch("${far(`t-${name}-fetch`)}")</script>`;
    const body = /svg|xml/.test(type) ? `<svg xmlns="http://www.w3.org/2000/svg">${inside}</svg>` : `<!doctype html><title>t</title>${inside}`;
    return { type, body: name === 'wide' ? Buffer.from(body, 'utf16le') : body, ...more };
  }])),
  // Markup a browser reads otherwise than it looks.
  '/misread': () => `<!doctype html><title>m</title><body>${[['<!x <style>>', '</style>'], ['</p title="<style>">', '</style>'], ['<?x <style>>', '</style>'], ['<noscript><style></noscript>', '</style>'], ['<iframe><style></iframe>', '</style>'], ['<svg><style><p>', '</style></svg>'], ['<svg><![CDATA[><style>]]>', '</style></svg>'], ['<!--><style>', '</style>']]
    .map(([a, z], i) => `${a}<link rel="preconnect" href="${far(`r-${i}`)}">${z}`).join('')}<link rel="preconnect&NewLine;" href="${far('r-line')}"><link rel="pre&#99;onnect&Tab;x" href="${far('r-tab')}"><link title=">" rel=preconnect href="${far('r-title')}">`,
  '/hints': () => ({ type: 'text/html', headers: { Link: [`<${far('n-escaped')}>; rel="pre\\connect"`, `<${far('n-second')}>; title="a, <b>"; rel="x preconnect"`, `<${far('n-bare')}>;rel=PRECONNECT;crossorigin`], 'Permissions-Policy': 'autoplay=("' },
    body: `<!doctype html><script>navigator.credentials.get({ identity: { providers: [{ configURL: 'https://n-sign-in.far.test/c.json', clientId: '1' }] } }).catch(() => {})</script>` }),
  '/proto.js': () => ({ type: 'text/javascript', body: `try { new WebSocket.prototype.constructor('ws://s-worker-proto.far.test/'); } catch {} fetch('${far('s-worker-proto-fetch')}').catch(() => {});` }),
  '/inner': () => `<!doctype html>${img('p-inner')}<link rel="preconnect" href="${far('p-inner-link')}"><script>fetch('${far('p-inner-fetch')}').catch(() => {}); const f = document.createElement('iframe'); document.body.append(f); f.src = '${far('p-inner-frame')}'; try { f.contentDocument.body.innerHTML = '${img('p-inner-blank')}'; } catch {}</script>`,
});

for (const [how, kind] of [['directly', {}], ['directly, websites at an address of their own', { own: true }], ['through Tor', { tor: true }], ['through Tor, websites at an address of their own', { tor: true, own: true }],
  ['through Tor, in a browser without a lock of its own (Connection-Allowlist)', { tor: true, own: true, args: ['--disable-features=ConnectionAllowlists'] }]]) {
  test(`nothing goes past the engine: a page opened ${how}`, { skip: chrome ? false : 'no Chrome found', timeout: 60000 }, async (t) => {
    const pages = {};
    const lab = await openLab(t, { ...kind, pages });
    Object.assign(pages, PAGES(lab.stunPort, kind.own));
    if (!kind.own && !kind.tor) { // once: the trap works
      const plain = await lab.browser.newPage();
      await plain.goto(`${lab.A}/leaks`, { waitUntil: 'domcontentloaded' });
      const names = () => new Set(lab.strayed.map((s) => s.text.split(':')[0]));
      await lab.until(() => names().size > 60, 'a plain tab reaches the trap', 15000);
      for (const name of ['m-frame', 'm-img', 's-frame-write', 's-frame-blob', 'p-refresh', 'WebRTC', '(connected)']) await lab.until(() => names().has(name), `the trap sees ${name}`);
      await plain.close();
      for (let n = -1; n !== lab.strayed.length; await sleep(1000)) n = lab.strayed.length; // Chrome still opens what it had queued for that tab
      lab.strayed.length = 0;
    }
    const f = await lab.open(`${lab.A}/leaks`);
    await lab.until(() => f.evaluate(() => Array.isArray(window.failed)), 'every step was tried');
    await sleep(500);
    const opened = await lab.tab.evaluate(() => { const b = window.__awproxBrowser; const all = b.tabs.map((t) => t.url); b.activate(b.tabs.find((t) => t.url.endsWith('/leaks')).id); return all; });
    for (const name of ['s-click-loose', 's-click-loose-event', 's-click-closed', 's-click-svg']) assert.ok(opened.includes(far(name)), `${name} is a tab of AWprox`);
    await sleep(200);
    const link = await (await f.$('#far')).boundingBox();
    await lab.tab.mouse.move(link.x + 5, link.y + 5);
    await sleep(1500);
    await lab.tab.mouse.down();
    await sleep(300);
    await lab.tab.mouse.up();
    await sleep(700);
    const direct = lab.strayed.map((s) => s.text).filter((s) => kind.tor || s !== 'WebRTC'); // calls work on a direct page, as in any browser
    assert.deepEqual([...new Set(direct)].sort(), []);
  });
}
