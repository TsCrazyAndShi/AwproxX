'use strict';
/**
 * A stand-in for Tor's SOCKS port in tests: SOCKS5 without a password, on 127.0.0.1.
 * It records every CONNECT ({ atyp, host, port }) and pipes it to targets[host] (a local port); any other host gets
 * "host unreachable" (REP 4). With `hold = true` it never answers a CONNECT, like a circuit that is still building.
 * With `drop = N` the next N CONNECTs are accepted and closed at once, like a circuit that dies mid-request.
 * Its own connections to the targets are marked `fakeTor`, so a test can tell them from the server's.
 */
const net = require('node:net');

function startFakeTor({ targets = {} } = {}) {
  const fake = { port: 0, requests: [], sockets: new Set(), hold: false, drop: 0, close: null };
  const reply = (rep) => Buffer.from([5, rep, 0, 1, 0, 0, 0, 0, 0, 0]);
  const server = net.createServer((sock) => {
    fake.sockets.add(sock);
    sock.on('close', () => fake.sockets.delete(sock));
    sock.on('error', () => {});
    let buf = Buffer.alloc(0);
    let greeted = false;
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!greeted) {
        if (buf.length < 2 || buf.length < 2 + buf[1]) return;
        buf = buf.subarray(2 + buf[1]);
        greeted = true;
        sock.write(Buffer.from([5, 0])); // no password
      }
      if (buf.length < 5) return;
      const atyp = buf[3];
      const end = atyp === 1 ? 8 : atyp === 4 ? 20 : 5 + buf[4];
      if (buf.length < end + 2) return;
      const host = atyp === 1 ? [...buf.subarray(4, 8)].join('.') : atyp === 4 ? buf.subarray(4, 20).toString('hex') : buf.subarray(5, end).toString();
      const port = buf.readUInt16BE(end);
      const rest = buf.subarray(end + 2);
      sock.off('data', onData);
      fake.requests.push({ atyp, host, port });
      if (fake.hold) return;
      if (fake.drop > 0) { fake.drop--; sock.end(reply(0)); return; }
      if (!targets[host]) { sock.end(reply(4)); return; }
      const up = new net.Socket();
      up.fakeTor = true;
      up.on('error', () => sock.destroy());
      sock.on('close', () => up.destroy());
      up.connect(targets[host], '127.0.0.1', () => {
        sock.write(reply(0));
        if (rest.length) up.write(rest);
        sock.pipe(up);
        up.pipe(sock);
      });
    };
    sock.on('data', onData);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    fake.port = server.address().port;
    fake.close = () => new Promise((done) => { for (const s of fake.sockets) s.destroy(); server.close(() => done()); });
    resolve(fake);
  }));
}

module.exports = { startFakeTor };
