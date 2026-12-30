# The owner's IDE

An app of AWprox OS that only owners have. It opens every file of the server (first the folder of AWprox), searches the code, edits with syntax colors and completion, opens up to six terminals, and restarts AWprox. It can do whatever the account that runs AWprox on the server can do, so the way in is strict and nothing about it can be switched off.

## Once: the passcode and the websites' address

```bash
npm run passcode -- <your user name>      # in the server's own terminal, in the folder of AWprox. It asks twice and shows nothing
```

Whoever got hold of your password still cannot make a passcode: that takes the server's terminal. At least 8 characters. A new one closes every IDE the old one opened, terminals included, within about 15 seconds.

In `.env`, if it is not there yet:

```ini
PROXY_SUBDOMAIN=web          # websites open at web.xdsglobal.com, not at AWprox's own address
```

Without it a website you open in AWprox has the same address as AWprox itself, and what runs in it could reach into this page and through it into the server. So the IDE stays closed until websites live elsewhere ([DEPLOYMENT.md](DEPLOYMENT.md) has the DNS record or tunnel for it). On your own computer nothing else is needed: open AWprox as `http://localhost:8080`, not as `127.0.0.1`.

## The way in

| Rule | Details |
| --- | --- |
| Owners only | The owner's own sign-in. API keys do not count, not even `ADMIN_API_KEY` |
| The passcode, always | Checked by the server (scrypt, as passwords). There is no setting that leaves it out |
| Five wrong ones | Then nobody gets in for 15 minutes, not even with the right one. Each is in the audit log with its address |
| HTTPS | Except on the server's own computer |
| It locks | After 15 minutes without use, or with *Lock*. As with a locked computer, what runs in the terminals goes on, nobody can type into it, and your passcode brings it back |
| It ends | After 12 hours, with a sign-out, a new passcode, another role, a restart, or when you close its window or the page. Its terminals end with it |

Unlocking gives the page a key that is only in its memory. It is in no cookie and no storage, works only in the sign-in that made it, and the server keeps only its hash. What you typed and did not save stays in the page while it is open, also when the IDE locks. Writing, clicking and scrolling count as use, a program that only prints does not.

The audit log (Owner Panel) names every unlock, wrong passcode, saved, made, moved and deleted file, terminal and restart. It does not hold what you type into a terminal.

## Good to know

- **Saving** never overwrites what somebody else saved meanwhile: it asks. Line ends stay as they were (a file that mixes them gets the kind most of its lines have). Files over 2 MB and files that are not text do not open.
- **Deleting** moves things into `ide-trash` in AWprox's data folder. Empty it yourself now and then. The folder that holds AWprox cannot be deleted here.
- **The terminal** does not get AWprox's settings (keys, database password) as variables. They are in `.env`, which the IDE can open like any file.
- **Restart AWprox** first reads every setting in `.env`, looks whether the address and port can be had, and starts what is saved now a second time, on a free port and without Tor and I2P. Only when all of that works does the real one restart; otherwise it goes on and shows why. That trial also brings the database's tables up to date. Works with `npm start`, systemd and Docker.
- **Under systemd** with the service file of [DEPLOYMENT.md](DEPLOYMENT.md) AWprox may write only into `data/`, so the IDE can read the code but not save it. To allow it, change `ReadWritePaths=` to the whole folder and give it to the account: `ReadWritePaths=/opt/awprox-x`, `sudo chown -R awprox: /opt/awprox-x`. Then somebody who breaks into AWprox could change its code too; decide whether that is worth it.
- Never run AWprox as root: the terminal would be root's.

Made with [Ace](https://ace.c9.io/) (editor), [xterm.js](https://xtermjs.org/) and [node-pty](https://github.com/lydell/node-pty) (terminal). Code: `server/ide.js`, `public/js/os/apps/ide.js`, `scripts/passcode.js`; tests: `test/ide.test.js`, `test/ide-ui.test.js`.
