# The two consoles

They look alike and do different things.

| | Startup console | Server console |
| --- | --- | --- |
| Where | In the browser, in AWprox OS | In the server's own terminal: `npm run cli` |
| Who | Everybody, for their own browser | Whoever may sign in to the server |
| Changes | This browser's settings, nothing else | `.env`, packages, the server |
| Server | Only looks, and secrets only show as "set" | Everything |

A web page never gets a way to run programs, install packages or change settings on the server. Every answer in the startup console says who gave it: **This browser** or **Server**.

## Startup console

Opens with **Esc** or **F2** while AWprox OS starts, every time (`config set boot.console always`), from Start, the power button, *Settings > Startup*, or `console` in the Terminal. With a lock screen PIN, the PIN comes first; before the desktop is there the console does not lock by itself. The same commands work in the Terminal.

| Command | |
| --- | --- |
| `status` | How this start went, the settings and the connection |
| `config` | Lists the startup settings. `get`, `set <name> <value>`, `reset <name>` or `reset all`, `check`, and `edit` (all of them as text; nothing is saved while a line is wrong) |
| `net` | `status`, `ip`, `ping [times]`, `config` |
| `proxy` | `status`, `start`, `stop`, `reconnect`, `test [address]`, `through direct\|tor\|i2p`, `clear` |
| `tor`, `i2p` | `status`, `on`, `off`, `test` |
| `pqc [website]` | Post-quantum key exchange of this connection, or of a website |
| `npm`, `db`, `server` | The server's packages, database and settings: owner only, only looking. `npm install` is refused and says where it works |
| `boot`, `safe`, `recovery`, `restart` | Where to go from here |
| `help`, `history`, `clear`, files and text tools | As in the Terminal: `a \| b`, `a > file`, `a && b`, Tab, arrow up, `!!` |

Startup settings: `boot.animation`, `boot.console`, `boot.windows`, `boot.apps`, `proxy.start`, `proxy.connect`, `proxy.reconnect`, `proxy.through`, `proxy.block-ads`, `proxy.test-url`, `proxy.latency-check`, `display.power-saving`, `lock.minutes`.

What it cannot do: change the device's IP address or DNS. That is the device's own network setting, out of reach of any web page; `net config` says what can be set instead.

## Server console

```bash
npm run cli                                  # asks for commands; Tab completes, arrow up brings earlier ones back
npm run cli -- config set PORT 9000          # does one thing and ends
```

| Command | |
| --- | --- |
| `status` | The server at a glance |
| `config` | Lists, sets, resets and checks `.env`. Every value is checked first; the file before the change is kept as `.env.bak`; secrets are never shown |
| `net` | Addresses, ports, what answers |
| `tor`, `i2p`, `proxy`, `pqc` | How they are set, whether they answer |
| `npm` | `list`, `newer`, `audit`, `about`, and `install`, `update`, `remove` (names are checked, no shell, asks first) |
| `db` | Checks the database ([DATABASE.md](DATABASE.md)) |
| `nginx` | Writes and tries the nginx configuration ([DEPLOYMENT.md](DEPLOYMENT.md)) |

Lines typed earlier are kept in `data/cli-history`, those with secrets left out. Changes take effect after a restart of AWprox.
