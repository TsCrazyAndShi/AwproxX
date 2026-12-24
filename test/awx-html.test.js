'use strict';
/** What the AWprox engine changes in a website's HTML (public/ax/html.js), shared by the server and the pages themselves. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { AwxHtml } = require('../public/ax/html.js');

const enc = (o) => Buffer.from(o).toString('base64url');
const to = (value, base) => { const u = new URL(value, base); return /^https?:$/.test(u.protocol) ? `/ax/${enc(u.origin)}${u.pathname}${u.search}${u.hash}` : u.href; };
const A = `/ax/${enc('https://a.test')}`;
const B = `/ax/${enc('https://b.test')}`;
const run = (html, o = {}) => { const r = AwxHtml.rewriter({ to, base: 'https://a.test/dir/page?x=1', ...o }); return r.push(html) + r.end(); };
const script = (s) => s.replace('location.host', 'L');

test('frames get engine addresses; blank and script frames stay as they are', () => {
  assert.equal(run('<iframe src="https://b.test/x?a=1&amp;b=2" id=f></iframe>'), `<iframe src="${B}/x?a=1&amp;b=2" id=f></iframe>`);
  assert.equal(run('<IFRAME SRC=/embed></IFRAME><frame src=\'in.html\'>'), `<IFRAME SRC="${A}/embed"></IFRAME><frame src="${A}/dir/in.html">`);
  assert.equal(run('<iframe src="//b.test/y">'), `<iframe src="${B}/y">`);
  for (const same of ['<iframe></iframe>', '<iframe src="">', '<iframe src="about:blank">', '<iframe src="javascript:false">', '<iframe src="blob:https://a.test/1">', '<iframe src="data:text/html,hi">', '<iframe src="https://">']) assert.equal(run(same), same);
});

test('a <base> goes to the engine, and addresses after it count from there', () => {
  assert.equal(run('<base href="https://b.test/lib/"><iframe src="f.html">'), `<base href="${B}/lib/"><iframe src="${B}/lib/f.html">`);
  assert.equal(run('<base target="_blank"><iframe src="f.html">'), `<base target="_blank"><iframe src="${A}/dir/f.html">`);
});

test('hints that make the browser connect by itself are switched off, other links are not', () => {
  assert.equal(run('<link rel="preconnect" href="https://b.test">'), '<link rel="x-awx-off" href="https://b.test">');
  assert.equal(run('<link rel=dns-prefetch href=//b.test><link href=x rel="Prerender">'), '<link rel="x-awx-off" href=//b.test><link href=x rel="x-awx-off">');
  assert.equal(run('<link rel="stylesheet preconnect" href=a.css>'), '<link rel="stylesheet" href=a.css>');
  for (const same of ['<link rel="stylesheet" href="https://b.test/a.css">', '<link rel="preload" as="font" href="/f">']) assert.equal(run(same), same);
  assert.equal(run('<link rel=icon href=/i.png>'), `<link rel=icon href="${A}/i.png">`); // the browser gets a popup's icon by itself, past the worker
  assert.equal(run('<script type="speculationrules">{"prefetch":[{"urls":["https://b.test"]}]}</script>'), '<script type="x-awx-off">{"prefetch":[{"urls":["https://b.test"]}]}</script>');
});

test('a page rule in <meta> is switched off and a refresh stays inside the engine', () => {
  assert.equal(run('<meta http-equiv="Content-Security-Policy" content="default-src none">'), '<meta http-equiv="x-awx-off" content="default-src none">');
  assert.equal(run('<meta http-equiv=refresh content="0;url=https://b.test/x">'), `<meta http-equiv=refresh content="0;url=${B}/x">`);
  assert.equal(run('<meta http-equiv="Refresh" content="5; URL=\'/y\'">'), `<meta http-equiv="Refresh" content="5; URL='${A}/y'">`);
  for (const same of ['<meta http-equiv="refresh" content="30">', '<meta name="description" content="url=https://b.test">', '<meta charset=utf-8>']) assert.equal(run(same), same);
});

test('inline scripts are handed over, data is not, and a changed file loses its checksum', () => {
  const script = (s) => s.toUpperCase();
  assert.equal(run('<script>a<b</script><script type="module">b</script><script type="text/javascript">c</script>', { script }), '<script>A<B</script><script type="module">B</script><script type="text/javascript">C</script>');
  assert.equal(run('<script type="application/json">{"a":1}</script><script type=importmap>{}</script>', { script }), '<script type="application/json">{"a":1}</script><script type=importmap>{}</script>');
  assert.equal(run('<script src="/a.js" integrity="sha384-x" crossorigin></script>', { script }), '<script src="/a.js" data-awx-integrity="sha384-x" crossorigin></script>');
  assert.equal(run('<link rel=modulepreload integrity=q href=/m.js><link rel=stylesheet integrity=r href=/m.css>', { script }), '<link rel=modulepreload data-awx-integrity=q href=/m.js><link rel=stylesheet integrity=r href=/m.css>');
  assert.equal(run('<script integrity=x src=a.js></script><script>a</script>'), '<script integrity=x src=a.js></script><script>a</script>', 'scripts that stay as they are keep it');
});

test('text that only looks like markup is left alone', () => {
  for (const same of ['<!-- <iframe src="https://b.test/x"> -->', '<textarea><iframe src="https://b.test/x"></iframe></textarea>', '<title><base href="https://b.test/"></title>', '<style>a:before{content:"<iframe src=https://b.test>"}</style>', '<iframesrc="https://b.test">', 'a < b and c <iframe', '<!--><p>', '<div title="<base href=https://b.test>">']) assert.equal(run(same), same);
  assert.equal(run('<!-- a --><iframe src=/x>'), `<!-- a --><iframe src="${A}/x">`);
  assert.equal(run('<textarea></textarea><iframe src=/x>'), `<textarea></textarea><iframe src="${A}/x">`);
});

test('a page is read the way a browser reads it', () => {
  const f = '<iframe src="/x"></iframe>'; const g = `<iframe src="${A}/x"></iframe>`;
  for (const lead of ['<!x <style>>', '<?php <style>>', '</ <style>>', '</p title="<style>">', '<!doctype html "<style>">', '<noscript><style></noscript>', '<iframe><style></iframe>', '<noembed><style></noembed>', '<svg><title/><style/></svg>', '<![CDATA[<style>]]>']) {
    assert.equal(run(lead + f), lead + g, lead);
    for (let cut = 1; cut < lead.length + 8; cut += 3) { const r = AwxHtml.rewriter({ to, base: 'https://a.test/' }); const s = lead + f; assert.equal(r.push(s.slice(0, cut)) + r.push(s.slice(cut)) + r.end(), lead + g, `${lead} cut at ${cut}`); }
  }
  assert.equal(run(`<iframe>${f}</iframe>`), `<iframe>${f}</iframe>`, 'what is inside a frame tag is text');
});

test('what makes a browser connect is off wherever it stands: a browser may take for markup what looks like text', () => {
  const link = '<link rel="preconnect" href="https://b.test">'; const off = '<link rel="x-awx-off" href="https://b.test">';
  for (const [a, z] of [['<svg><style><p>', '</style></svg>'], ['<textarea>', '</textarea>'], ['<!-- ', ' -->'], ['<noscript>', '</noscript>'], ['<svg><![CDATA[', ']]></svg>'], ["<p title='", "'>"]]) {
    assert.equal(run(a + link + z), a + off + z, a);
    for (let cut = a.length; cut < a.length + link.length; cut += 5) { const r = AwxHtml.rewriter({ to, base: 'https://a.test/' }); const s = a + link + z; assert.equal(r.push(s.slice(0, cut)) + r.push(s.slice(cut)) + r.end(), a + off + z, `${a} cut at ${cut}`); }
  }
  assert.equal(run("<script>x='<link rel=\"dns-prefetch\" href=\"//b.test\">'+'<link rel=\\'preconnect\\'>'</script>", { script: (s) => s }), "<script>x='<link rel=\"x-awx-off\" href=\"//b.test\">'+'<link rel=\\'preconnect\\'>'</script>", 'code stays code');
  for (const rel of ['preconnect&NewLine;', 'pre&#99;onnect', '&Tab;prerender', 'PreConnect']) assert.equal(run(`<link rel="${rel}" href=x>`), '<link rel="x-awx-off" href=x>', rel);
  assert.equal(run('<textarea><script type="speculationrules">{}</script></textarea>'), '<textarea><script type="x-awx-off">{}</script></textarea>');
});

test('a document in a page (a PDF, a drawing) goes through the engine like a frame', () => {
  assert.equal(run('<object data="/a.pdf"></object><embed src="https://b.test/b.pdf">'), `<object data="${A}/a.pdf"></object><embed src="${B}/b.pdf">`);
});

test('through Tor and I2P the modules a page names get engine addresses', () => {
  const o = { full: true, modules: true, script: (s) => s };
  assert.equal(run('<link rel=stylesheet integrity=q href=/a.css><link rel=preload as=style integrity=q href=/a.css>', o), `<link rel=stylesheet data-awx-integrity=q href="${A}/a.css"><link rel=preload as=style data-awx-integrity=q href="${A}/a.css">`, 'styles are changed on their way too');
  assert.equal(run('<object type=text/html data="/a">text</object>', o), `<object data-awx-type=text/html data-awx-data="${A}/a">text</object>`, 'an object stays empty');
  assert.equal(run('<script type="importmap">{"imports":{"react":"https://b.test/r.js","/x.js":"./y.js"},"scopes":{"/s/":{"a":"/a.js"}},"integrity":{"/a.js":"sha384-q"}}</script>', o), `<script type="importmap">{"imports":{"react":"${B}/r.js","${A}/x.js":"${A}/dir/y.js"},"scopes":{"${A}/s/":{"a":"${A}/a.js"}}}</script>`);
  assert.equal(run('<script type="importmap">{"imports":{"a":"/a.js"}}</script>', { script: (s) => s }), '<script type="importmap">{"imports":{"a":"/a.js"}}</script>');
});

test('a frame that carries its own HTML gets the page script and the same changes inside', () => {
  const tag = '<script src="/ax/rt.js"></script>';
  assert.equal(run('<iframe srcdoc="<p>hi</p><iframe src=&quot;https://b.test/x?a&amp;amp;b&quot;>"></iframe>', { tag }).split('srcdoc=')[1], `"&lt;script src=&quot;/ax/rt.js&quot;>&lt;/script>&lt;p>hi&lt;/p>&lt;iframe src=&quot;${B}/x?a&amp;amp;b&quot;>"></iframe>`.replaceAll('&lt;', '<'));
});

test('the page script comes first: after <head>, else after the doctype, else at the very start', () => {
  const tag = '<T>';
  assert.equal(run('<!doctype html><html><head lang=en><title>x</title></head>', { tag }), '<!doctype html><html><head lang=en><T><title>x</title></head>');
  assert.equal(run('<!DOCTYPE html>\n<p>no head</p>', { tag }), '<!DOCTYPE html><T>\n<p>no head</p>');
  assert.equal(run('<p>nothing</p>', { tag }), '<T><p>nothing</p>');
  assert.equal(run('<!-- <head> --><html><head><p>', { tag }), '<!-- <head> --><html><head><T><p>');
  assert.equal(run('<header>x</header>', { tag }), '<T><header>x</header>');
  assert.equal(run('', { tag }), '<T>');
});

test('without the worker every address goes to the engine', () => {
  const full = (h) => run(h, { full: true });
  assert.equal(full('<img src="https://b.test/a.png" srcset="https://b.test/a.png 1x, /b.png 2x,c.png">'), `<img src="${B}/a.png" srcset="${B}/a.png 1x, ${A}/b.png 2x, ${A}/dir/c.png">`);
  assert.equal(full('<link rel=stylesheet href=//b.test/a.css><script src=/a.js></script>'), `<link rel=stylesheet href="${B}/a.css"><script src="${A}/a.js"></script>`);
  assert.equal(full('<video poster=/p.jpg src=v.mp4></video><object data="https://b.test/o"></object><form action="/go">'), `<video poster="${A}/p.jpg" src="${A}/dir/v.mp4"></video><object data="${B}/o"></object><form action="${A}/go">`);
  assert.equal(full('<div style="background:url(\'https://b.test/x.png\')" data-src="https://b.test/y">'), `<div style="background:url('${B}/x.png')" data-src="https://b.test/y">`);
  assert.equal(full('<style>@import "https://b.test/i.css";p{background:url(/z.png)}</style>'), `<style>@import "${B}/i.css";p{background:url(${A}/z.png)}</style>`);
  assert.equal(full('<a href="https://b.test/x">link</a><img src="data:image/gif;base64,R0">'), '<a href="https://b.test/x">link</a><img src="data:image/gif;base64,R0">');
  assert.equal(run('<img src="https://b.test/a.png">'), '<img src="https://b.test/a.png">', 'with the worker, only what it cannot see is changed');
});

test('cut anywhere into two pieces, a page comes out the same', () => {
  const html = '<!doctype html><html><head><!-- c --><base href="https://b.test/lib/"><link rel=preconnect href=x><title>a<b</title><script>if(a<b){"</p>"}</script><meta http-equiv="refresh" content="9;url=/r"></head><body><iframe src="f.html?a=1&amp;b=2"></iframe><textarea><iframe src=q></textarea><img src="https://a.test/i.png"><p>end &lt; <b>x</b></p></body></html>';
  for (const o of [{}, { full: true }]) {
    const opts = { to, base: 'https://a.test/dir/page', tag: '<T>', script: (s) => s.toUpperCase(), ...o };
    const whole = (() => { const r = AwxHtml.rewriter(opts); return r.push(html) + r.end(); })();
    assert.ok(whole.includes(`${B}/lib/f.html?a=1&amp;b=2`) && whole.includes('IF(A<B)'));
    for (let i = 1; i < html.length; i++) { const r = AwxHtml.rewriter(opts); assert.equal(r.push(html.slice(0, i)) + r.push(html.slice(i)) + r.end(), whole, `cut at ${i}`); }
  }
});

test('a page read byte by byte keeps its text and gets the right address for names outside ASCII', () => {
  const bytes = (s) => Buffer.from(s, 'utf8').toString('latin1');
  const got = run(bytes('<p>Zoë ☃</p><iframe src="/é?q=☃">'), { text: (s) => Buffer.from(s, 'latin1').toString('utf8') });
  assert.equal(Buffer.from(got, 'latin1').toString('utf8'), `<p>Zoë ☃</p><iframe src="${A}/%C3%A9?q=%E2%98%83">`);
});

test('the engine\'s own tag is left alone, also when every address is changed', () => {
  const r = AwxHtml.rewriter({ to: (v) => `/ax/${v}`, base: 'https://a.test/', tag: '<script src="/ax/rt.js?1"></script>', full: true });
  assert.equal(r.push('<!doctype html><html><head><img src="/a.png">') + r.end(), '<!doctype html><html><head><script src="/ax/rt.js?1"></script><img src="/ax//a.png">');
});

test('a comment ends where a browser ends it, and what follows is read', () => {
  const frame = '<iframe src="/x"></iframe>'; const changed = '<iframe src="/ax//x"></iframe>';
  for (const c of ['<!-- a -->', '<!-->', '<!--->', '<!-- a --!>', '<!-- <script> -->']) {
    for (const cut of [0, 3, 8]) { const r = AwxHtml.rewriter({ to: (v) => `/ax/${v}`, base: 'https://a.test/' }); const s = c + frame; assert.equal(r.push(s.slice(0, cut)) + r.push(s.slice(cut)) + r.end(), c + changed, `${c} cut at ${cut}`); }
  }
});

test('a page made to be slow is not', () => {
  const cases = { 'comments and no head': `<html>${'<!-- a -->'.repeat(3000)}<p>x`, 'names that never end': '<a'.repeat(200000), 'one huge tag': `<div ${'a=b '.repeat(9000)}>`, 'an unfinished hint in a title': `<title>${'<link '.repeat(200000)}`, 'one enormous script': `<script>${'a=1;'.repeat(2500000)}</script>`, 'one huge script': `<script>${'a=1;'.repeat(500000)}</script>` };
  for (const [name, html] of Object.entries(cases)) {
    const at = process.cpuUsage(); const r = AwxHtml.rewriter({ to: (v) => v, base: 'https://a.test/', tag: '<T>', full: true, script: (x) => x });
    let out = ''; for (let i = 0; i < html.length; i += 8192) out += r.push(html.slice(i, i + 8192));
    out += r.end();
    assert.equal(out.replace('<T>', ''), html, name);
    const { user } = process.cpuUsage(at); // not the clock: other tests run at the same time
    assert.ok(user < 1e6, `${name}: ${Math.round(user / 1000)} ms`);
  }
});

test('one tag cannot hold up the server either: what is in it is limited, and nothing in it takes longer than its size', () => {
  const n = 200000; const o = { to: (v, b) => new URL(v, b).pathname, base: 'https://a.test/', full: true, modules: true, script: (x) => x.toUpperCase() };
  const cases = { 'a refresh made of spaces': `<meta http-equiv=refresh content='${' '.repeat(n)}"'>`, 'pictures made of commas': `<img srcset="${','.repeat(n)}x">`, 'a million pictures': `<img srcset="${'a 1x,'.repeat(n)}">`, 'a million addresses': `<p style="${'url(a) '.repeat(n)}">`, 'a style full of them': `<style>${'url(a) '.repeat(n)}</style>` };
  for (const [name, html] of Object.entries(cases)) {
    const at = process.cpuUsage(); const r = AwxHtml.rewriter(o); r.push(html); r.end();
    const { user } = process.cpuUsage(at);
    assert.ok(user < 1e6, `${name}: ${Math.round(user / 1000)} ms`);
  }
  assert.throws(() => { const r = AwxHtml.rewriter(o); r.push(`<div ${'a=b '.repeat(20000)}>`); }, /attributes/);
  const long = 'a;'.repeat(1.5e6);
  assert.ok(run(`<script>${long}</script><script>b</script>`, o).endsWith(`${long}</script><script>B</script>`), 'a script of 3 MB goes on as it is');
  const refresh = (y, z) => `<meta http-equiv="refresh" content=" 5 ; URL = '${y}'"><meta http-equiv="refresh" content="0,${z}"><meta http-equiv="refresh" content="0 url=${z}">`;
  assert.equal(run(refresh('/y', '/z')), refresh(`${A}/y`, `${A}/z`));
});

test('frames in frames in frames: the page does not grow without end', () => {
  let html = '<p>x'; for (let i = 0; i < 200; i++) html = `<iframe srcdoc="${html.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe>`;
  const at = Date.now(); const r = AwxHtml.rewriter({ to, base: 'https://a.test/', tag: '<script src="/ax/rt.js"></script>' });
  assert.ok((r.push(html) + r.end()).length < html.length * 2 && Date.now() - at < 60);
});

test('a frame sealed by its sandbox has no worker: every address in its page is changed, and its script knows', () => {
  const page = (sandbox) => run(`<iframe ${sandbox} srcdoc="<img src='https://b.test/p.png'>"></iframe>`, { tag: '<T>', frame: '<script src="rt.js"></script>' }).split('srcdoc=')[1];
  assert.equal(page('sandbox="allow-scripts"'), `"<script data-awx=&quot;sealed&quot; data-at=&quot;${A}/&quot; src=&quot;rt.js&quot;></script><img src=&quot;${B}/p.png&quot;>"></iframe>`);
  for (const open of ['', 'sandbox="allow-scripts allow-same-origin"']) assert.equal(page(open), `"<script src=&quot;rt.js&quot;></script><img src='https://b.test/p.png'>"></iframe>`);
});

test('what an element does on an event is a script too', () => {
  assert.equal(run('<a onclick="go(location.host)" title="location.host">x</a>', { script }), '<a onclick="go(L)" title="location.host">x</a>');
  assert.equal(run('<a onclick=\'say("caf&eacute;", location.host)\'>x</a>', { script }), '<a onclick=\'say("caf&eacute;", location.host)\'>x</a>', 'an entity it does not know: left alone');
});
