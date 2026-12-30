# Putting AWprox X on a server

Written for `xdsglobal.com`; every command takes another domain too. Nothing here was run on the real server: no part of this work had access to it. What was checked, and how, is at the end.

## 1. The app

```bash
sudo mkdir -p /opt/awprox-x && sudo chown "$USER" /opt/awprox-x
git clone <your repository> /opt/awprox-x && cd /opt/awprox-x
npm ci --omit=dev          # Node.js 22.23.5 or newer (22.x)
npm run init-env           # makes .env with random keys. An .env from before has no SESSION_SECRET: npm run cli -- config new-secret SESSION_SECRET (signs everybody out once)
npm run cli -- config check
```

In `.env`:

```ini
NODE_ENV=production
HOST=127.0.0.1                      # only nginx or the tunnel on this machine reaches it
PORT=8080
PUBLIC_URL=https://xdsglobal.com
TRUST_PROXY=loopback
PROXY_SUBDOMAIN=web                 # websites open at web.xdsglobal.com, away from accounts (safer)
PQC_MODE=hybrid
```

An owner's account and its passcode for the [IDE](IDE.md): `npm run set-role -- <name> owner`, then `npm run passcode -- <name>`.

`npm run cli` edits the same file and checks every value before it is saved (see [CONSOLE.md](CONSOLE.md)). For the database see [DATABASE.md](DATABASE.md).

Keep it running with systemd, `/etc/systemd/system/awprox.service`:

```ini
[Unit]
Description=AWprox X
After=network-online.target
Wants=network-online.target

[Service]
User=awprox
WorkingDirectory=/opt/awprox-x
ExecStart=/usr/bin/node cloud-server.js
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/opt/awprox-x/data

[Install]
WantedBy=multi-user.target
```

```bash
sudo useradd --system --home /opt/awprox-x awprox
sudo mkdir -p /opt/awprox-x/data && sudo chown -R awprox: /opt/awprox-x/data /opt/awprox-x/.env
sudo systemctl daemon-reload && sudo systemctl enable --now awprox
curl -s http://127.0.0.1:8080/api/health        # {"ok":true,...}
```

From now on `.env` belongs to `awprox`, and only it and root can read it: change settings with `sudo npm run cli` (the file keeps its owner), try the database with `sudo -u awprox npm run db:check`.

## 2. The way in: pick one

| | Use it when | File |
| --- | --- | --- |
| **A. nginx with its own certificate** | The server has a public address (Cloudflare's proxy in front is fine) | `deploy/nginx/xdsglobal.com.conf` |
| **B. nginx behind a Cloudflare Tunnel** | No open ports; Cloudflare holds the certificate | `deploy/nginx/xdsglobal.com.tunnel.conf` |
| **C. the tunnel straight to the app** | The simplest; nothing between them is needed | none: service `http://localhost:8080` |
| **D. every domain that points here** | Many names, each with a certificate of its own | `deploy/nginx/any-domain.conf` |

The files are the output of `npm run nginx`. Make yours with the options that fit, for example an older nginx:

```bash
nginx -v
npm run --silent nginx -- --nginx 1.18.0 > awprox.conf        # --domain example.com, --tunnel, --any-domain, --port 9000, --no-www, --pqc classical
npm run nginx -- --check                                      # tries it with the nginx on this machine, before anything is installed
```

### A. nginx with its own certificate

DNS: `A`/`AAAA` records for `xdsglobal.com`, `www.xdsglobal.com` and `web.xdsglobal.com`.

```bash
sudo mkdir -p /var/www/letsencrypt
# The certificate first: nginx does not start with a file that is not there yet. This once certbot answers on port 80 itself.
sudo systemctl stop nginx
sudo certbot certonly --standalone -d xdsglobal.com -d www.xdsglobal.com -d web.xdsglobal.com
sudo cp deploy/nginx/xdsglobal.com.conf /etc/nginx/conf.d/awprox.conf
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl start nginx
```

Renewals need no stop: change certbot to the webroot once with `sudo certbot certonly --webroot -w /var/www/letsencrypt -d xdsglobal.com -d www.xdsglobal.com -d web.xdsglobal.com`, and add `--deploy-hook "systemctl reload nginx"`.

### B and C. Cloudflare Tunnel

```yaml
# /etc/cloudflared/config.yml
ingress:
  - service: http://127.0.0.1:8090      # B: nginx's local entrance.  C: http://127.0.0.1:8080
```

```bash
sudo cp deploy/nginx/xdsglobal.com.tunnel.conf /etc/nginx/conf.d/awprox.conf        # B only
sudo nginx -t && sudo systemctl reload nginx                                         # B only
cloudflared tunnel route dns <tunnel> xdsglobal.com && cloudflared tunnel route dns <tunnel> web.xdsglobal.com
```

In Cloudflare turn on *SSL/TLS > Always Use HTTPS*, and leave *Network > WebSockets* on.

### D. Every domain that points here

Certificates as in A, one for each name, then:

```bash
sudo cp deploy/nginx/any-domain.conf /etc/nginx/conf.d/awprox.conf
# nginx picks the certificate while it runs, by the name asked for, and then it is no longer root. Its account (www-data on
# Debian and Ubuntu, nginx elsewhere) must be able to read them. The last line again after every new name; renewals keep it.
sudo chgrp -R www-data /etc/letsencrypt/live /etc/letsencrypt/archive
sudo chmod 750 /etc/letsencrypt/live /etc/letsencrypt/archive
sudo chmod 640 /etc/letsencrypt/archive/*/privkey*.pem
sudo nginx -t && sudo systemctl restart nginx
```

The price: somebody who breaks into nginx can read the keys. With A they cannot.

### Docker

```bash
printf '\nPOSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" >> .env      # once: the database keeps the password of its first start
docker compose up -d

printf '\nMYSQL_PASSWORD=%s\n' "$(openssl rand -hex 24)" >> .env         # or with MySQL
docker compose -f docker-compose.mysql.yml up -d
```

Both files set `DATABASE_URL`, `HOST`, `PORT`, `DATA_DIR` and `TRUST_PROXY` themselves, whatever `.env` says. The app listens on `127.0.0.1:8080`, so A to D above work as they are.

## What nginx does with each address

| Address | What it is | Handling |
| --- | --- | --- |
| `/ax/`, `/axt/`, `/axi/`, `/remote` | Websites: straight, through Tor, through I2P, through a proxy of your own | Passed on piece by piece, no buffering, uploads of any size, 1 hour of silence allowed, WebSockets, not even an error log |
| `/socket.io/` | Chat and calls | WebSocket |
| everything else | Pages, API, AI answers | 12 MB uploads, 5 minutes |
| port 80 | | Certificate checks, else to HTTPS |
| another name, or the bare address | | No answer, no certificate |
| while the app restarts | | A neutral "back in a moment" page |

nginx keeps no list of requests for any of them: it would say who opened which website.

Security headers other than `Strict-Transport-Security` come from the app, because they differ by page. TLS 1.2 and 1.3 only, with post-quantum key exchange where nginx has OpenSSL 3.5 or newer ([PQC.md](PQC.md)). The visitor's real address reaches the app through `CF-Connecting-IP` (believed only from Cloudflare's own addresses) and `X-Forwarded-For`.

## 3. After it is up

```bash
curl -sI https://xdsglobal.com | grep -iE "^HTTP|strict-transport"
curl -s  https://xdsglobal.com/api/connection     # your address, "https":true, "forwarded":true
curl -sI http://xdsglobal.com | grep -i location   # https://xdsglobal.com/
```

Then in the browser: sign in, open a website, send a message. The startup console (`net`, `proxy test`, `pqc`) says the same in words.

| What you see | Why |
| --- | --- |
| Everybody shares one limit, or `address` is 127.0.0.1 | `TRUST_PROXY` is wrong; the server log names the right value |
| Chat reconnects all the time | A proxy in between drops `Upgrade`; compare with the generated file |
| "Back in a moment" that stays, or 502 | The app is not running: `journalctl -u awprox -n 50` |
| 413 on an upload in chat | `CHAT_MAX_UPLOAD_MB` was raised without `client_max_body_size` |
| Websites do not open, the rest works | `web.xdsglobal.com` has no DNS record or certificate |
| `cannot load certificate` and `Permission denied` in nginx's error log | D without the last commands there |
| `is there but cannot be read (EACCES)` | `.env` belongs to `awprox`: use `sudo` as in part 1 |
| `unknown directive "http2"` or `"ssl_reject_handshake"` | An older nginx: `npm run nginx -- --nginx <version>` |

## Updating

```bash
cd /opt/awprox-x && git pull && npm ci --omit=dev && sudo -u awprox npm run db:check && sudo systemctl restart awprox
```

`db:check` says which changes the new version will make to the tables. They are made at the start, one server at a time. Take a copy first: the folder `data/` for SQLite, else

```bash
pg_dump -h 127.0.0.1 -U awprox awprox > copy.sql                                                        # PostgreSQL
mysqldump --single-transaction --no-tablespaces -h 127.0.0.1 -u awprox -p awprox > copy.sql          # MySQL, MariaDB
```

## What was checked

- All generated files with nginx's own parser library (crossplane), and by a test that compares them with the generator. The checker gixy names two things: `$ssl_protocol` and `$ssl_curve` in a header (OpenSSL writes them, no visitor can), and a hint of low importance about HTTP/2.
- With the real nginx 1.30.9 (OpenSSL 3.5) in front of the app, on Windows, with certificates of its own: `test/nginx.test.js` starts it and goes through HTTPS, HTTP/2, the redirects, other names, the key exchange, forged addresses, the tunnel's entrance, a website piece by piece in both directions, WebSockets, sign-up, chat and a restart. Pages in Chrome the same way.
- **Not checked:** nginx on Linux, certbot, Cloudflare, Docker, systemd, and the server behind xdsglobal.com. `npm run nginx -- --check` and `sudo nginx -t` are the first things to run there.
