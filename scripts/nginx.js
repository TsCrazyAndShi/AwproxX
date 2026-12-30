#!/usr/bin/env node
'use strict';
/*
 * The nginx configuration for AWprox, written for the server it runs on.
 *
 *   npm run nginx                              prints it for xdsglobal.com
 *   npm run nginx -- --domain example.com      for another domain
 *   npm run nginx -- --tunnel                  only the entrance for a Cloudflare Tunnel: no certificates, nothing public
 *   npm run nginx -- --any-domain              every domain that points here, each with a certificate of its own name
 *   npm run nginx -- --check                   tries the result with the nginx on this computer, before anything is installed
 *
 * More: --port 8080 (AWprox), --entrance 8090 (the tunnel's), --nginx 1.18.0 (made for that version; without it, for the
 * nginx found here), --pqc classical|pq (as PQC_MODE in .env), --no-www.
 * deploy/nginx/*.conf are its output for nginx 1.25.1 and newer; test/nginx.test.js keeps them the same.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { selfSigned } = require('./self-signed');

// https://www.cloudflare.com/ips/ (read 2026-12-29). Only these may name the visitor when Cloudflare forwards to port 443.
const CLOUDFLARE = ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22', '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32'];
const NEWEST = '1.25.1'; // the newest version anything below depends on
const atLeast = (have, need) => { const [a, b] = [have, need].map((v) => v.split('.').map(Number)); const i = a.findIndex((n, k) => n !== b[k]); return i < 0 || a[i] > b[i]; };
const indent = (text, by) => text.split('\n').map((l) => (l ? ' '.repeat(by) + l : l)).join('\n');

const CURVES = {
  hybrid: '# Post-quantum key exchange: with OpenSSL 3.5 or newer nginx offers X25519MLKEM768 by itself. Leave ssl_ecdh_curve out:\n# a list without that name would switch it off without a word.',
  classical: 'ssl_ecdh_curve X25519:prime256v1:secp384r1; # no post-quantum key exchange',
  pq: 'ssl_ecdh_curve X25519MLKEM768; # post-quantum or nothing (OpenSSL 3.5 or newer): older browsers cannot connect',
};
const AWAY = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="5"><title>Back in a moment</title><style>body{display:grid;place-content:center;min-height:90vh;margin:0;padding:1rem;font:1.05rem/1.5 system-ui;text-align:center;color:#1d2433;background:#f4f6fb}h1{margin:0;font-size:1.5rem}</style><h1>Back in a moment</h1><p>The site is restarting. This page tries again by itself.</p></html>';

/** The configuration as text. */
function render({ domain = 'xdsglobal.com', port = 8080, entrance = 8090, version = NEWEST, tunnel = false, anyDomain = false, www = true, pqc = 'hybrid', web = 'web' } = {}) {
  const http2On = atLeast(version, '1.25.1');
  const listen = (extra = '') => `listen 443 ssl${http2On ? '' : ' http2'}${extra};\nlisten [::]:443 ssl${http2On ? '' : ' http2'}${extra};${http2On ? '\nhttp2 on;' : ''}`;
  const names = [domain, `${web}.${domain}`];
  const cert = `/etc/letsencrypt/live/${anyDomain ? '$ssl_server_name' : domain}`;
  const tls = `ssl_certificate     ${cert}/fullchain.pem;
ssl_certificate_key ${cert}/privkey.pem;
ssl_protocols ${pqc === 'pq' ? '' : 'TLSv1.2 '}TLSv1.3;
ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305;
ssl_prefer_server_ciphers off;
ssl_session_cache shared:awprox:20m;
ssl_session_timeout 1d;
ssl_session_tickets off;
${CURVES[pqc]}`;
  const hsts = 'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;';
  const servers = [];

  if (!tunnel) {
    servers.push(`# Port 80: certificate checks, and the way to HTTPS.
server {
  listen 80${anyDomain ? ' default_server' : ''};
  listen [::]:80${anyDomain ? ' default_server' : ''};
  server_name ${anyDomain ? '_' : [...names, ...(www ? [`www.${domain}`] : [])].join(' ')};
  server_tokens off;
  access_log off;
  location ^~ /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
  location / { return 301 https://$host$request_uri; }
}`);
    if (!anyDomain) {
      servers.push(`# Any other name, or the bare address: no answer, and no certificate that would tell whose server this is.
server {
${indent(listen(' default_server'), 2)}
  server_name _;
  server_tokens off;
  access_log off;
${indent(atLeast(version, '1.19.4') ? `ssl_reject_handshake on;\n${tls.split('\n').slice(2).join('\n')}\nreturn 421; # a browser may still ask over a connection it opened for one of our names` : `${tls}\nreturn 444;`, 2)}
}`);
      if (www) servers.push(`# www leads to the short name, so everybody has one sign-in.
server {
${indent(listen(), 2)}
  server_name www.${domain};
  server_tokens off;
  access_log off;
${indent(tls, 2)}
  ${hsts}
  return 301 https://${domain}$request_uri;
}`);
    }
  }

  servers.push(`server {
${tunnel ? '' : `${indent(listen(anyDomain ? ' default_server' : ''), 2)}\n`}  # For cloudflared on this computer (service: http://127.0.0.1:${entrance}). Plain HTTP, any domain, not reachable from outside.
  listen 127.0.0.1:${entrance};
  server_name ${anyDomain ? '_' : names.join(' ')};
  server_tokens off;
  access_log off; # it would keep who opened which website and looked for whom. AWprox has a log of its own
${tunnel ? '' : `${indent(tls, 2)}\n`}
  # One header from here, so nginx's own answers carry it too. All other security headers are AWprox's (they differ by page).
  proxy_hide_header Strict-Transport-Security;
  ${hsts}

  # Who the visitor is: Cloudflare's word counts when Cloudflare connected, and nobody else's. AWprox then hears one address
  # (TRUST_PROXY=loopback, its default).
  real_ip_header CF-Connecting-IP;
  set_real_ip_from 127.0.0.1;${tunnel ? '' : `\n${CLOUDFLARE.map((r) => `  set_real_ip_from ${r};`).join('\n')}`}

  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_set_header X-Forwarded-Proto $awx_proto;
  proxy_set_header X-AWX-TLS "${tunnel ? '' : `$ssl_protocol${atLeast(version, '1.21.5') ? ' $ssl_curve' : ''}`}"; # shown under Settings, Security
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection $awx_connection;
  proxy_connect_timeout 5s;

  # Websites' cookies all live at AWprox's address: longer headers than nginx expects, in both directions.
  large_client_header_buffers 4 32k;${tunnel || atLeast(version, '1.19.7') ? '' : '\n  http2_max_field_size 32k;\n  http2_max_header_size 128k;'}
  proxy_buffer_size 64k;
  proxy_buffers 4 64k;
  proxy_busy_buffers_size 64k;
  gzip off; # AWprox compresses by itself

  # Websites, straight (/ax/), through Tor (/axt/), through I2P (/axi/) and through a proxy of your own (/remote): passed on
  # piece by piece as they come, WebSockets and uploads of any size too. No error log: it would name the website.
  location ~ ^/(?:ax[ti]?/|remote$) {
    error_log /dev/null crit;
    proxy_ignore_headers X-Accel-Redirect X-Accel-Expires X-Accel-Limit-Rate X-Accel-Buffering X-Accel-Charset; # a website gives nginx no orders
    client_max_body_size 0;
    proxy_request_buffering off;
    proxy_buffering off;
    proxy_read_timeout 1h;
    proxy_send_timeout 1h;
    proxy_pass http://awprox;
  }

  # Everything else: pages, scripts, accounts, chat and calls (Socket.IO keeps its connection busy), AI answers.
  location / {
    client_max_body_size 12m; # chat files; a little more than CHAT_MAX_UPLOAD_MB
    proxy_read_timeout 5m;
    proxy_pass http://awprox;
  }

  # While AWprox restarts.
  error_page 502 504 =503 @away;
  location @away {
    default_type text/html;
    ${hsts}
    add_header Cache-Control no-store always;
    add_header Retry-After 5 always;
    return 503 '${AWAY}';
  }
}`);

  const what = tunnel ? 'behind a Cloudflare Tunnel' : anyDomain ? 'for every domain that points here' : `for ${domain}`;
  return `# AWprox X behind nginx, ${what}. Written by \`npm run nginx\` (scripts/nginx.js); docs/DEPLOYMENT.md says how to install it.
# Made for nginx ${version}${version === NEWEST ? ' and newer. An older one stops at words it does not know: npm run nginx -- --nginx 1.18.0' : ''}

# WebSockets need "Connection: upgrade". Everything else gets an empty one, which keeps the connections to AWprox open.
map $http_upgrade $awx_connection { default upgrade; '' ''; }
# https when the visitor reached nginx over HTTPS, or Cloudflare, whose tunnel then comes to the local entrance.
map $https$http_x_forwarded_proto $awx_proto { default http; ~^on https; https https; }

upstream awprox {
  server 127.0.0.1:${port};
  keepalive 64;
}

${servers.join('\n\n')}
`;
}

/** What the nginx on this computer says about itself: { version, openssl }, or null without one. */
function installed(bin = 'nginx') {
  const r = spawnSync(bin, ['-V'], { encoding: 'utf8' });
  const text = `${r.stdout || ''}${r.stderr || ''}`;
  const version = /nginx version: \S+?\/(\d+\.\d+\.\d+)/.exec(text)?.[1];
  return version ? { version, openssl: /running with OpenSSL (\d+\.\d+\.\d+)/.exec(text)?.[1] || /built with OpenSSL (\d+\.\d+\.\d+)/.exec(text)?.[1] || '' } : null;
}

/**
 * Puts the configuration into `dir` so that it can run there without root: for this computer only, on other ports, with
 * throwaway certificates instead of Let's Encrypt's. Returns nginx's main file.
 */
function trial(text, dir, { http = 18080, https = 18443, names = [], main = '' } = {}) {
  const here = (name) => path.join(dir, name).replaceAll('\\', '/'); // in nginx's files \n is a new line, also in C:\new
  for (const name of new Set([...names, ...Array.from(text.matchAll(/\/etc\/letsencrypt\/live\/([\w.-]+)\//g), (m) => m[1])])) {
    const { key, cert } = selfSigned([name, `www.${name}`, `web.${name}`]);
    fs.mkdirSync(here(`live/${name}`), { recursive: true });
    fs.writeFileSync(here(`live/${name}/privkey.pem`), key);
    fs.writeFileSync(here(`live/${name}/fullchain.pem`), cert);
  }
  fs.mkdirSync(here('logs')); // nginx for Windows opens a log there before it reads anything
  const six = Object.values(os.networkInterfaces()).flat().some((a) => a.address === '::1') ? '[::1]' : '[::]'; // a server with IPv6 switched off has no ::1, yet nginx starts there
  fs.writeFileSync(here('site.conf'), text
    .replaceAll('/etc/letsencrypt/live', here('live'))
    .replace('/var/www/letsencrypt', here('webroot'))
    .replace(/listen (\[::\]:)?(80|443)\b/g, (_all, v6, port) => `listen ${v6 ? six : '127.0.0.1'}:${port === '80' ? http : https}`)
    .replaceAll('/dev/null', process.platform === 'win32' ? 'nul' : '/dev/null'));
  fs.writeFileSync(here('nginx.conf'), `${main}pid ${here('nginx.pid')};\nerror_log stderr;\nevents {}\nhttp {\n  access_log off;\n${['client_body', 'proxy', 'fastcgi', 'uwsgi', 'scgi'].map((n) => `  ${n}_temp_path ${here(n)};`).join('\n')}\n  include ${here('site.conf')};\n}\n`);
  return here('nginx.conf');
}

/** Lets nginx itself read the configuration (`nginx -t`) in a temporary folder. Nothing that is running is touched. */
function tryOut(text, bin = 'nginx') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-nginx-'));
  try {
    const r = spawnSync(bin, ['-t', '-p', dir, '-c', trial(text, dir)], { encoding: 'utf8' });
    return { ok: r.status === 0, said: `${r.stdout || ''}${r.stderr || ''}${r.error?.message || ''}`.replaceAll(dir.replaceAll('\\', '/'), '').trim() };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function options(args) {
  const o = {};
  const word = { '--domain': ['domain', /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i], '--port': ['port', /^\d{1,5}$/], '--entrance': ['entrance', /^\d{1,5}$/], '--nginx': ['version', /^\d+\.\d+\.\d+$/], '--pqc': ['pqc', /^(?:hybrid|classical|pq)$/], '--web': ['web', /^[a-z0-9-]+$/i] };
  const flag = { '--tunnel': ['tunnel', true], '--any-domain': ['anyDomain', true], '--no-www': ['www', false], '--check': ['check', true] };
  for (let i = 0; i < args.length; i++) {
    if (flag[args[i]]) { const [k, v] = flag[args[i]]; o[k] = v; continue; }
    const [name, form] = word[args[i]] || [];
    if (!name) throw new Error(`${args[i]} is not an option. See the top of scripts/nginx.js.`);
    const value = args[++i];
    if (!form.test(value || '')) throw new Error(`${args[i - 1]} needs a value like ${{ domain: 'example.com', version: '1.24.0', pqc: 'hybrid', web: 'web' }[name] || '8080'}.`);
    o[name] = value;
  }
  return o;
}

function main() {
  const { check, ...o } = options(process.argv.slice(2));
  const here = installed();
  if (!o.version && here && !atLeast(here.version, NEWEST)) o.version = here.version;
  const text = render(o);
  if (!check) { process.stdout.write(text); return; }
  if (!here) { console.log('nginx is not on this computer. Run this on the server: npm run nginx -- --check'); process.exitCode = 2; return; }
  const { ok, said } = tryOut(text);
  console.log(`nginx ${here.version}, OpenSSL ${here.openssl || 'unknown'}: ${ok ? 'the configuration is fine' : 'the configuration is not accepted'}\n${said}`);
  console.log(here.openssl && atLeast(here.openssl, '3.5.0') ? 'Post-quantum key exchange: yes, with current browsers.' : 'Post-quantum key exchange: no, it needs OpenSSL 3.5 (Debian 13, Ubuntu 26.04) or Cloudflare in front, which has it.');
  process.exitCode = ok ? 0 : 1;
}

if (require.main === module) { try { main(); } catch (err) { console.error(err.message); process.exitCode = 1; } }

module.exports = { render, installed, trial, tryOut, NEWEST };
