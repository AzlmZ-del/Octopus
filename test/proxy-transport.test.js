import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import { once } from 'node:events';
import { upstreamFetch } from '../lib/upstream.js';

// Public test-only key and certificate for the loopback HTTPS target.
const cert = `-----BEGIN CERTIFICATE-----
MIIBLzCB16ADAgECAggJGq4JnBDEQzAKBggqhkjOPQQDAjAUMRIwEAYDVQQDEwkx
MjcuMC4wLjEwHhcNMjAwMTAxMDAwMDAwWhcNNDAwMTAxMDAwMDAwWjAUMRIwEAYD
VQQDEwkxMjcuMC4wLjEwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAATXYSg/ox6N
/Qtc/rXxfBZ+m4HMFF02PXqlVProiDgl98n519/8KcPiMdrK73hRq7OTkIjq1ZrE
QkJ+EKzgYAMWoxMwETAPBgNVHREECDAGhwR/AAABMAoGCCqGSM49BAMCA0cAMEQC
IEkCNMbJ17s3XcuK5O63vwfvFiRrYYVzQm6F0Us+hIHwAiBm+y8ZuNAzLkGWytJR
T0egcW84TSvZ8GNYoNOb4cnReA==
-----END CERTIFICATE-----`;
const key = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgK7GnJ8htLpVe5rdw
EFnFgkCqod/SEArKBbvQMZfw8I6hRANCAATXYSg/ox6N/Qtc/rXxfBZ+m4HMFF02
PXqlVProiDgl98n519/8KcPiMdrK73hRq7OTkIjq1ZrEQkJ+EKzgYAMW
-----END PRIVATE KEY-----`;

test('installed undici transports requests through loopback HTTP, CONNECT and SOCKS proxies', { timeout: 15000 }, async t => {
  const sockets = new Set();
  const servers = [];
  const track = socket => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => sockets.delete(socket));
    return socket;
  };
  t.after(async () => {
    const closing = servers.map(server => new Promise(resolve => server.close(resolve)));
    for (const socket of sockets) socket.destroy();
    await Promise.all(closing);
  });
  async function listen(server) {
    servers.push(server);
    server.on('connection', track);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server.address().port;
  }
  const direct = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected direct fetch'); });
  const dnsLookup = dns.lookup;
  const lookup = t.mock.method(dns, 'lookup', (hostname, ...args) => {
    assert.equal(hostname, '127.0.0.1', 'only numeric loopback lookup is permitted');
    return dnsLookup(hostname, ...args);
  });
  const tlsConnect = tls.connect;
  const tlsCalls = t.mock.method(tls, 'connect', options => {
    assert.equal(options.host, '127.0.0.1');
    return track(tlsConnect({ ...options, ca: cert }));
  });
  const received = [];
  async function respond(req, res) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    received.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true }));
  }
  const targetPort = await listen(http.createServer(respond));
  const securePort = await listen(https.createServer({ key, cert }, respond));
  const forwarded = [];
  const connected = [];
  const proxy = http.createServer((req, res) => {
    const url = new URL(req.url);
    assert.equal(url.origin, `http://127.0.0.1:${targetPort}`);
    forwarded.push({ url: req.url, auth: req.headers['proxy-authorization'] });
    const headers = { ...req.headers };
    delete headers['proxy-authorization'];
    const outgoing = http.request({ hostname: '127.0.0.1', port: targetPort, path: url.pathname + url.search, method: req.method, headers, agent: false }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    outgoing.on('socket', track);
    outgoing.on('error', () => res.destroy());
    req.pipe(outgoing);
  });
  proxy.on('connect', (req, client, head) => {
    assert.equal(req.url, `127.0.0.1:${securePort}`);
    connected.push({ target: req.url, auth: req.headers['proxy-authorization'] });
    const upstream = track(net.connect({ host: '127.0.0.1', port: securePort }, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
    }));
    client.once('close', () => upstream.destroy());
    upstream.once('error', () => client.destroy());
  });
  const proxyPort = await listen(proxy);
  const proxyUrl = `http://sample-user:sample-secret@127.0.0.1:${proxyPort}`;
  const expectedAuth = `Basic ${Buffer.from('sample-user:sample-secret').toString('base64')}`;
  for (const [scheme, port] of [['http', targetPort], ['https', securePort]]) {
    await t.test(`${scheme.toUpperCase()} target reaches the proxy with credentials isolated`, async () => {
      const result = await upstreamFetch(`${scheme}://127.0.0.1:${port}/v1/models?test=proxy`, {
        method: 'POST', body: 'sample-body', headers: { authorization: 'Bearer sample-target-key' }, signal: AbortSignal.timeout(3000),
      }, { proxy: true, globalProxy: proxyUrl });
      assert.equal(result.status, 200);
      assert.deepEqual(await result.json(), { ok: true });
      const last = received.at(-1);
      assert.equal(last.method, 'POST');
      assert.equal(last.body, 'sample-body');
      assert.equal(last.url, '/v1/models?test=proxy');
      assert.equal(last.headers.authorization, 'Bearer sample-target-key');
      assert.equal(last.headers['proxy-authorization'], undefined);
    });
  }
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].auth, expectedAuth);
  assert.equal(connected.length, 1);
  assert.equal(connected[0].auth, expectedAuth);
  assert.equal(tlsCalls.mock.callCount(), 1);

  const socksRequests = [];
  const socks = net.createServer(client => {
    let buffer = Buffer.alloc(0);
    let greeted = false;
    const onData = chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!greeted) {
        if (buffer.length < 2 || buffer.length < 2 + buffer[1]) return;
        assert.equal(buffer[0], 5);
        assert.ok(buffer.subarray(2, 2 + buffer[1]).includes(0));
        buffer = buffer.subarray(2 + buffer[1]);
        greeted = true;
        client.write(Buffer.from([5, 0]));
      }
      if (buffer.length < 5) return;
      assert.deepEqual([...buffer.subarray(0, 4)], [5, 1, 0, 3]);
      const length = 7 + buffer[4];
      if (buffer.length < length) return;
      const hostname = buffer.subarray(5, length - 2).toString();
      const port = buffer.readUInt16BE(length - 2);
      assert.equal(hostname, 'proxy-target.invalid');
      assert.equal(port, targetPort);
      socksRequests.push({ hostname, port, type: buffer[3] });
      const head = buffer.subarray(length);
      client.removeListener('data', onData);
      client.pause();
      const upstream = track(net.connect({ host: '127.0.0.1', port: targetPort }, () => {
        client.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]));
        if (head.length) upstream.write(head);
        client.pipe(upstream).pipe(client);
        client.resume();
      }));
      client.once('close', () => upstream.destroy());
      upstream.once('error', () => client.destroy());
    };
    client.on('data', onData);
  });
  const socksPort = await listen(socks);
  for (const protocol of ['socks5', 'socks5h']) {
    await t.test(`${protocol} sends the target hostname to the proxy without local DNS`, async () => {
      const result = await upstreamFetch(`http://proxy-target.invalid:${targetPort}/${protocol}`, {
        signal: AbortSignal.timeout(3000),
      }, { proxy: true, channelProxy: `${protocol}://127.0.0.1:${socksPort}`, globalProxy: proxyUrl });
      assert.deepEqual(await result.json(), { ok: true });
      assert.equal(received.at(-1).url, `/${protocol}`);
      assert.equal(received.at(-1).headers['proxy-authorization'], undefined);
    });
  }
  assert.ok(socksRequests.length >= 1);
  assert.ok(socksRequests.every(request => request.type === 3));

  await t.test('a rejected CONNECT cannot fall back to a direct target request', async () => {
    const rejected = http.createServer();
    let connects = 0;
    rejected.on('connect', (req, client) => {
      assert.equal(req.url, `127.0.0.1:${securePort}`);
      connects++;
      client.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
    });
    const port = await listen(rejected);
    const before = received.length;
    await assert.rejects(upstreamFetch(`https://127.0.0.1:${securePort}/blocked`, {
      signal: AbortSignal.timeout(3000),
    }, { proxy: true, globalProxy: `http://127.0.0.1:${port}` }), /fetch failed/i);
    assert.ok(connects >= 1);
    assert.equal(received.length, before);
  });
  assert.equal(direct.mock.callCount(), 0);
  assert.ok(lookup.mock.calls.every(call => call.arguments[0] === '127.0.0.1'));
});
