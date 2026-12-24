'use strict';
/** Scripts of websites read their own address and frame (location, top, parent) through stand-ins (public/ax/script.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { AwxScript } = require('../public/ax/script.js');

const CHANGED = [
  ['location.href', '$awxL(location).href'],
  ['window.location.host', '$awxS(window).location.host'],
  ['location.href="x"', '$awxL(location).href="x"'],
  ['f(location)', 'f($awxL(location))'],
  ['function f(location){return location.x}', 'function f(location){return $awxL(location).x}'],
  ['(a,location)=>location', '(a,location)=>$awxL(location)'],
  ['x=`location ${location.href} top`', 'x=`location ${$awxL(location).href} top`'],
  ['a/location.x/2', 'a/$awxL(location).x/2'],
  ['if(location)/location/.test(b)', 'if($awxL(location))/location/.test(b)'],
  ['if(top!==self)top.location=self.location', 'if($awxT(top)!==self)$awxS($awxT(top)).location=$awxS(self).location'], // a frame may not move the page around it by itself
  ['window.parent.location = x', '$awxS($awxS(window).parent).location = x'],
  ['w=open("");w.location="x"', 'w=open("");$awxS(w).location="x"'], // a blank window: nothing in it would send the address to the engine
  // The object is looked at, never the property's name: x is any expression, read once.
  ['this.location.name', '$awxS(this).location.name'],
  ['a.b(c)[d].location', '$awxS(a.b(c)[d]).location'],
  ['(a||b).location', '$awxS((a||b)).location'],
  ['x?.location?.href', '$awxS(x)?.location?.href'],
  ['a?.b.location.href', '$awxS(a?.b)?.location.href'], ['f(a?.b).location', '$awxS(f(a?.b)).location'], ['a?.b(c.location)', 'a?.b($awxS(c).location)'], // what stops at a missing value still does
  ['if(a){}else(e=b).location=1', 'if(a){}else $awxS((e=b)).location=1'], ['function f(){return(b).location}', 'function f(){return $awxS((b)).location}'], // words stay apart
  ['a\n  .location', '$awxS(a\n  ).location'],
  ['await e.location', 'await $awxS(e).location'],
  ['new URL(e.location)', 'new URL($awxS(e).location)'],
  // Where it starts is not clear, or cannot be wrapped: the property's stand-in.
  ['new Foo(x).location', 'new Foo(x).$awx_l'],
  ['super.location', 'super.$awx_l'],
  ['function(){}.bind(e).location', 'function(){}.bind(e).$awx_l'],
  // Written by its bare name: the page goes somewhere, unless the script has a variable of that name.
  ['location = "x"', '$awxL(location).href = "x"'],
  ['var top=1;location=2', 'var top=1;$awxL(location).href=2'],
  ['if(a)location=b;else location=c', 'if(a)$awxL(location).href=b;else $awxL(location).href=c'],
  ['function f(){location="x"}', 'function f(){$awxL(location).href="x"}'],
  ['try{location=a}catch(e){b();location=c}', 'try{$awxL(location).href=a}catch(e){b();$awxL(location).href=c}'],
  ['class A{m(){location=1}}', 'class A{m(){$awxL(location).href=1}}'],
  ['f.contentWindow.location=a', '$awxS(f.contentWindow).location=a'],
  ['window.top===window.self', '$awxS(window).top===window.self'],
  ['e!==e.top', 'e!==$awxS(e).top'],
  ['var top=r.top;x=top+1', 'var top=r.top;x=$awxT(top)+1'],
  ['a=b\n/location/g', 'a=b\n/$awxL(location)/g'], // a division: the line goes on
  ['a?location:b', 'a?$awxL(location):b'],
  ["// location\nlocation.x", "// location\n$awxL(location).x"],
  ['!function(w,l){}(window,location)', '!function(w,l){}(window,$awxL(location))'],
  ['for(const location of a)b(location)', 'for(const location of a)b($awxL(location))'],
  ['`${`${location.a}`}`', '`${`${$awxL(location).a}`}`'],
  ['if(a&&location){}', 'if(a&&$awxL(location)){}'],
  ['e.location.reload()', '$awxS(e).location.reload()'],
  ['typeof location.href', 'typeof $awxL(location).href'],
  ['a?b:location=c', 'a?b:$awxL(location).href=c'],
  ['parent.postMessage(a)', '$awxP(parent)[$awxM](a)'],
  ['window.parent===window', '$awxS(window).parent===window'],
  ['self.parent.location.href', '$awxS($awxS(self).parent).location.href'],
  // Values in brackets.
  ['x=[location,top]', 'x=[$awxL(location),$awxT(top)]'], ['x[location]=1', 'x[$awxL(location)]=1'], ['f({url:location})', 'f({url:$awxL(location)})'], ['f({location})', 'f({location:$awxL(location)})'],
  ['x={...location}', 'x={...$awxL(location)}'], ['f([location])', 'f([$awxL(location)])'], ['x={[location]:1}', 'x={[$awxL(location)]:1}'], ['({a:location}).a', '({a:$awxL(location)}).a'],
  // Taken out of a window by name.
  ['var {location:e}=window', 'var {$awx_l:e}=window'],
  ['const{top:o,self:t}=window,n=o', 'const{$awx_t:o,self:t}=window,n=o'],
  ['let {a,location,parent} = self;', 'let {a,$awx_l:location,$awx_p:parent} = self;'],
  ['({location:{search:s}}=globalThis)', '({$awx_l:{search:s}}=globalThis)'],
];
const SAME = [
  'node.parent.children', 'rect.top+rect.left', 'el.style.top="1px"', 'delete a.location',
  'let location;location="x"',
  'var a,location=1;location=2',
  'function f(a,location){location=2}',
  'f=({location=1})=>{location=2}',
  'class B extends f({a:1}){m(){}location=2}',
  'class C extends D{location=2}',
  'a={location:1}',
  '(location)=>1',
  '({location})=>1',
  'const{top:o,left:l}=e.getBoundingClientRect()',
  'const{location:l}=this.props',
  'const{top,left}=window.screen',
  'x={location:1,top:2}==window',
  // Names in patterns, however deep.
  'const [location,setLocation]=useState()', '({a:location}=b)', 'const{a:location}=b', '({target:parent})=>1', '([top,left])=>1', 'const{a,...location}=b', '[a,[location]]=b', '({a:[parent]})=>1', 'for(const[location]of a);', 'for(const{b:top}of a);', 'function f([location],{x:top}){}', '({m([location]){}})', 'const{a:{b:location}}=c',
  // Names of a module's own, loop labels, and asking whether there is such a name at all (a worker has no top or parent).
  'import{top,left}from"./enums.js"', 'import d,{location as l,parent}from"x"', 'var top=1;export{top}', 'export{location}from"./x"', 'export{a as location,parent as b}', 'top:for(;;){for(;;)break top}', 'parent:while(a){continue parent}', 'typeof parent', 'typeof top!=="undefined"', 'if(typeof location=="object"){}',
  // With a value for when there is none.
  'const{a,b:location=5}=c', 'const[location=5]=c', '({b:location=5})=>1',
  'var location=1',
  'x="location.href"',
  '/location/.test(a)',
  'r.top+5',
  's.top=5',
  'class A{location=1;get location(){return 1}}',
  'class A{location;top}',
  'x={location(){}}',
  'x.location()',
  'x={a:1}/location.b/1',
  'return/location/',
  'm(location){}',
  '{m(location){}}',
];

test('reads of location, top and parent go to the stand-ins', () => {
  for (const [from, to] of CHANGED) assert.equal(AwxScript.rewrite(from), to, from);
});

test('names, strings, comments, regular expressions, keys and writes stay as they are', () => {
  for (const s of SAME) assert.equal(AwxScript.rewrite(s), s);
});

test('a script it cannot follow comes back untouched', () => {
  for (const s of ['location.href; "open', 'location.href; `open ${', 'location.href)', 'if(a){location.href', 'location.href; /open']) assert.equal(AwxScript.rewrite(s), s);
});

test('code put first goes after the opening comments and "use strict", however many there are', () => {
  assert.equal(AwxScript.prepend("/* a */ // b\n'use strict';x", 'A;'), "/* a */ // b\n'use strict';A;x");
  assert.equal(AwxScript.prepend('/* a */x', 'A;'), 'A;/* a */x');
  const licences = '/* one **/\n'.repeat(400);
  const at = Date.now();
  assert.equal(AwxScript.prepend(`${licences}x`, 'A;'), `A;${licences}x`);
  assert.ok(Date.now() - at < 500, `${Date.now() - at} ms`);
});

test('what comes out is still a script, and a megabyte of it takes well under a second', () => {
  const vm = require('node:vm');
  const parses = (s) => { try { new vm.Script(`async()=>{${s}\n}`); return true; } catch { return false; } };
  for (const [from, to] of CHANGED) assert.equal(parses(to), parses(from), to);
  const big = 'function a(b){var c=window.location.href,d="x\\"y",e=/[/]\\//g.test(d)?top:b;return c/2/e}\n'.repeat(12000);
  const t = performance.now();
  const out = AwxScript.rewrite(big);
  assert.ok(performance.now() - t < 1000 && out.includes('$awxS(window).location.href'));
});

test('a call with a very long list of arguments', () => {
  const many = 'location,'.repeat(200000);
  assert.equal(AwxScript.rewrite(`f(${many}1)`), `f(${many.replaceAll('location', '$awxL(location)')}1)`);
});

test('a message says which window sends it: x.postMessage() is read through the sender\'s own $awxM', () => {
  for (const [from, to] of [
    ['frame.contentWindow.postMessage(m, "*")', 'frame.contentWindow[$awxM](m, "*")'],
    ['parent.postMessage({a: 1}, o)', '$awxP(parent)[$awxM]({a: 1}, o)'],
    ['w?.postMessage(m)', 'w?.[$awxM](m)'],
    ['e.source\n  .postMessage(m)', 'e.source\n  [$awxM](m)'],
    ['w.postMessage.call(w, m)', 'w[$awxM].call(w, m)'],
  ]) assert.equal(AwxScript.rewrite(from), to, from);
  for (const s of ['postMessage(m)', 'w.postMessage = f', 'if (w.postMessage) go()', 'class A { postMessage(m) {} }', '({ postMessage: 1 })', '"x.postMessage(1)"']) assert.equal(AwxScript.rewrite(s), s);
  // The same property, whatever the object is.
  const port = { postMessage: (m) => `got ${m}` };
  assert.equal(new Function('port', '$awxM', AwxScript.rewrite('return port.postMessage(1)'))(port, { [Symbol.toPrimitive]: () => 'postMessage' }), 'got 1');
});

test('a tiny file that unpacks to megabytes does not hold up the server, nor does one visitor with many', async (t) => {
  const zlib = require('node:zlib');
  const { createScripts } = require('../server/awx-scripts.js');
  const scripts = createScripts();
  t.after(() => scripts.close());
  const body = zlib.gzipSync(`location.x;${'a=b;'.repeat(3e6)}`);
  assert.ok(body.length < 16384);
  const files = Array.from({ length: 6 }, (_, i) => zlib.gzipSync(`var n=${i};location.x;${'a=b;'.repeat(3e6)}`));
  const { gunzipSync } = zlib; let most = 0; // what is unpacked here, on the server's own thread
  zlib.gunzipSync = (...a) => { const b = gunzipSync(...a); most = Math.max(most, b.length); return b; };
  t.after(() => { zlib.gunzipSync = gunzipSync; });
  const done = [];
  const many = files.map((f) => scripts.change({ kind: 'script', body: f, coding: 'gzip', pack: 'gzip', who: 'one' }).then(() => done.push('one')));
  await new Promise((r) => { setTimeout(r, 60); });
  const r = await scripts.change({ kind: 'script', body, coding: 'gzip', pack: 'gzip', who: 'other' });
  done.push('other');
  zlib.gunzipSync = gunzipSync;
  assert.match(zlib.gunzipSync(r.body).toString('latin1', 0, 3000), /\$awxL\(location\)\.x/);
  assert.ok(done.length <= 4, `the other visitor waited for ${done.length - 1} files`);
  assert.ok(most <= 256 * 1024, `${most} bytes were unpacked while everybody else waited`);
  await Promise.all(many);
});

test('a kept file takes the room it needs, and a worker is never handed the file of a plain script', async (t) => {
  const { createScripts } = require('../server/awx-scripts.js');
  const scripts = createScripts();
  t.after(() => scripts.close());
  const r = await scripts.change({ kind: 'script', body: Buffer.from('location.x'), coding: '', pack: 'gzip' });
  assert.equal(r.body.buffer.byteLength, r.body.length);
  const plain = await scripts.change({ kind: 'script', body: Buffer.from('/*w*/top.x'), coding: '', pack: '' });
  const worker = await scripts.change({ kind: 'worker', body: Buffer.from('top.x'), coding: '', pack: '', start: '/*w*/' });
  assert.notEqual(worker.body.toString(), plain.body.toString());
});

test('through Tor a script and a style name engine addresses themselves: the browser is not allowed any other', async (t) => {
  const { createScripts } = require('../server/awx-scripts.js');
  const scripts = createScripts();
  t.after(() => scripts.close());
  const enc = (s) => Buffer.from(s).toString('base64url'); const A = `/axt/~${enc('https://a.test')}`; const B = `/axt/~${enc('https://b.test')}`;
  const change = async (kind, text) => (await scripts.change({ kind, body: Buffer.from(text), coding: '', pack: '', keep: false, base: 'https://a.test/dir/file', prefix: '/axt/~' }))?.body.toString().split('\n').pop() ?? text;
  for (const [from, to] of [
    ['import a from "https://b.test/x.js";a()', `import a from "${B}/x.js";a()`], ["import{b as c}from'/y.js'", `import{b as c}from"${A}/y.js"`], ['import "//b.test/z.js"', `import "${B}/z.js"`], ['export*from"/m.js"', `export*from"${A}/m.js"`],
    ['import("/lazy.js").then(f)', `import($awxI("/lazy.js","${A}/dir/file")).then(f)`], ['import(x?a:b,{with:{type:"json"}})', `import($awxI(x?a:b,"${A}/dir/file"),{with:{type:"json"}})`],
  ]) assert.equal((await change('script', from)).replace(/^.*\}\)\);/, ''), to);
  for (const same of ['import a from "./near.js"', 'import b from "react"', 'x={from:"/a"}', 'a.import("/x")', 'x=import.meta.url', 'from="/x"', '// import "/x"']) assert.equal(await change('script', same), same);
  assert.equal(await change('style', '@import "/a.css";p{background:url(https://b.test/x.png)}q{mask:url(#m)}i{src:url("data:x")}'), `@import "${A}/a.css";p{background:url(${B}/x.png)}q{mask:url(#m)}i{src:url("data:x")}`);
});

test('a script is changed once for everybody, and only so many are kept', async (t) => {
  const { createScripts } = require('../server/awx-scripts.js');
  const scripts = createScripts(6000);
  t.after(() => scripts.close());
  const file = (n) => ({ kind: 'script', body: Buffer.from(`var n = ${n}; location.host;${' '.repeat(900)}`), coding: '', pack: '', start: '' });
  const [a, b] = await Promise.all([scripts.change(file(1)), scripts.change(file(1))]);
  assert.match(a.body.toString(), /\$awxL\(location\)\.host/);
  assert.equal(a, b, 'two who ask at once wait for the same work');
  assert.equal(await scripts.change(file(1)), a, 'later ones get what is there');
  assert.notEqual(await scripts.change({ ...file(1), pack: 'gzip' }), a, 'packed another way it is another file');
  assert.notEqual(await scripts.change({ ...file(1), kind: 'worker', start: 'var w;' }), a, 'so is one that starts as a worker');
  assert.equal(await scripts.change({ ...file(1), body: Buffer.from('var x = 1') }), null, 'nothing to change');
  await scripts.change(file(1));
  for (const n of [2, 3]) await scripts.change(file(n));
  assert.equal(await scripts.change(file(1)), a, 'the last used stay');
  assert.notEqual(await scripts.change({ ...file(1), keep: false }), a, 'nothing is remembered for Tor and I2P');
  for (const n of [4, 5, 6, 7]) await scripts.change(file(n));
  assert.notEqual(await scripts.change(file(1)), a, 'the longest unused goes when there is no room');
});
