'use strict';
// Web Push (RFC 8291 aes128gcm shifrlash + RFC 8292 VAPID), tashqi paketlarsiz, Node 18+.
// VAPID kalitlari birinchi ishga tushishda DATA/vapid.json ga yoziladi (repoga tushmaydi).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const b64u = buf => Buffer.from(buf).toString('base64url');
const unb64u = s => Buffer.from(String(s), 'base64url');

function loadVapid(dataDir) {
  const file = path.join(dataDir, 'vapid.json');
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (v.publicKey && v.privateJwk) return v;
  } catch (e) {}
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' });
  const v = {
    publicKey: b64u(Buffer.concat([Buffer.from([4]), unb64u(pub.x), unb64u(pub.y)])),
    privateJwk: privateKey.export({ format: 'jwk' }),
    created: new Date().toISOString(),
  };
  fs.writeFileSync(file, JSON.stringify(v), { mode: 0o600 });
  return v;
}

function vapidHeader(vapid, endpoint, contact) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact }));
  const key = crypto.createPrivateKey({ key: vapid.privateJwk, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${vapid.publicKey}`;
}

const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

// RFC 8291: xabarni brauzer kaliti (p256dh) va auth sirri bilan shifrlash
function encrypt(sub, payload, fixed) { // fixed: faqat sinov uchun (RFC 8291 namunasi)
  const uaPublic = unb64u(sub.keys.p256dh);
  const authSecret = unb64u(sub.keys.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('bad_keys');
  const as = crypto.createECDH('prime256v1');
  let asPublic;
  if (fixed) { as.setPrivateKey(unb64u(fixed.asPrivate)); asPublic = as.getPublicKey(); } else asPublic = as.generateKeys();
  const shared = as.computeSecret(uaPublic);
  const prkKey = hmac(authSecret, shared);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]));
  const salt = fixed ? unb64u(fixed.salt) : crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'binary')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'binary')).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, ct]);
}

// Natija: 'ok', 'gone' (obuna o'chgan, saqlamaslik kerak) yoki 'fail'
async function sendPush(vapid, sub, data, contact) {
  try {
    const body = encrypt(sub, JSON.stringify(data));
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
    const r = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        TTL: '86400', Urgency: 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        Authorization: vapidHeader(vapid, sub.endpoint, contact),
      },
      body, signal: ctl.signal,
    });
    clearTimeout(t);
    if (r.status === 404 || r.status === 410) return 'gone';
    if (!r.ok) { console.error('push', r.status, await r.text().catch(() => '')); return 'fail'; }
    return 'ok';
  } catch (e) { console.error('push', e.message); return 'fail'; }
}

module.exports = { loadVapid, sendPush, encrypt, vapidHeader };
