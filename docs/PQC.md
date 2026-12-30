# Post-quantum cryptography

A large quantum computer could open TLS connections that are recorded today, unless their keys were agreed with ML-KEM (NIST FIPS 203). AWprox X uses it wherever the other side does. It contains no cryptography of its own: all of it is OpenSSL's, in Node.js and nginx, and the visitor's browser's.

## Where it applies

| Connection | Who decides | ML-KEM |
| --- | --- | --- |
| Visitor to Cloudflare | Cloudflare | Yes, by default (X25519MLKEM768), with browsers that have it |
| Visitor to nginx | nginx's OpenSSL | Yes with OpenSSL 3.5+; older ones stay classical |
| Visitor straight to AWprox (`TLS_CERT_FILE`) | `PQC_MODE` | Yes |
| Cloudflare to the server | Cloudflare Tunnel | Yes by default; `cloudflared --post-quantum` refuses anything else |
| **AWprox to websites** | `PQC_MODE` | Yes, with websites that offer it |
| Through Tor or I2P | their own encryption, then `PQC_MODE` for the website | The networks themselves: not AWprox's to change |

## Modes

```ini
PQC_MODE=hybrid      # default
```

| Mode | Offers | A website without ML-KEM |
| --- | --- | --- |
| `hybrid` | X25519MLKEM768 and X25519 in one message: safe as long as either holds (RFC 10024) | Opens the classical way, no extra round trip |
| `classical` | X25519, P-256, P-384, P-521 | Opens. For networks whose filters choke on the longer first message |
| `pq` | Only groups with ML-KEM, TLS 1.3 | Does not open, and the page says why: many websites, for now, and every plain `http://` address, which has no encryption at all |

## Checks and what happens when something is missing

- At the start AWprox asks Node.js whether it has ML-KEM (22.20 and newer from nodejs.org do). Without it, `hybrid` becomes classical and the log says so; `pq` stops the start rather than being less than it says.
- **Settings > Security > Post-quantum protection** shows both connections as they are, and checks any website. So do the lock in the Browser's address bar, `pqc` in the consoles, and `npm run cli -- pqc`.
- Behind Cloudflare the page asks Cloudflare (`/cdn-cgi/trace`) how it was reached. Behind nginx it is told by nginx (`$ssl_curve`, 1.21.5 and newer). When nobody can tell, it says "not known".

For nginx: `npm run nginx -- --pqc classical` or `--pqc pq` writes the matching `ssl_ecdh_curve`. In hybrid mode the line is left out on purpose: OpenSSL 3.5 offers ML-KEM by itself, and a list without its name would switch it off without a word.

## Limits

- A few old servers stop at the longer first message that ML-KEM needs. AWprox does not quietly try again without it, because then anybody on the way could switch it off by breaking the first try. The page says the site could not be reached; `PQC_MODE=classical` opens such sites.
- Only the key exchange is post-quantum. Certificates are still signed with RSA or ECDSA, because no public authority signs with ML-DSA yet; that matters for impersonation once such computers exist, not for traffic recorded today.
- Pure ML-KEM for TLS is still a draft; `pq` therefore accepts the hybrids first and ML-KEM-768/1024 alone where OpenSSL has it.
- Synced data, chat and files are protected on the way, not encrypted from end to end. Voice and video calls use WebRTC's DTLS, whose key exchange the browsers choose.
- Not every website has it: on 2026-12-29 Cloudflare, Google and Wikipedia did, github.com did not.

Depends on: Node.js 22.20+ (OpenSSL 3.5), and for the visitor's side nginx with OpenSSL 3.5+ or Cloudflare.

Sources: [FIPS 203](https://csrc.nist.gov/pubs/fips/203/final), [RFC 10024](https://www.rfc-editor.org/info/rfc10024), [ML-KEM for TLS 1.3 (draft)](https://datatracker.ietf.org/doc/draft-ietf-tls-mlkem/), [Node.js TLS](https://nodejs.org/docs/latest-v22.x/api/tls.html), [nginx and PQC](https://blog.nginx.org/blog/pqc-nginx), [Cloudflare](https://developers.cloudflare.com/ssl/post-quantum-cryptography/).
