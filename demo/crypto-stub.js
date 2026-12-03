// Browser demo only: stands in for node:crypto in src/main/db.js (password hashing). The demo's passwords are the
// published sample ones and nothing leaves the browser, so a small fast hash is enough here. The desktop app uses
// real scrypt. Also gives the page the tiny part of Node's Buffer that db.js uses (Buffer.from(hex, 'hex')).
class Bytes extends Uint8Array {
  toString(enc) {
    if (enc !== 'hex') return new TextDecoder().decode(this);
    return [...this].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
}
const fromHex = (hex) => Bytes.from(String(hex).match(/../g) ?? [], (h) => parseInt(h, 16));

if (!globalThis.Buffer) globalThis.Buffer = { from: (v, enc) => (enc === 'hex' ? fromHex(v) : Bytes.from(new TextEncoder().encode(String(v)))) };

export default {
  randomBytes: (n) => crypto.getRandomValues(new Bytes(n)),
  /** demo stand-in for scrypt: a repeatable 32-bit mixing hash stretched to `len` bytes */
  scryptSync(password, salt, len) {
    const text = `${salt}:${password}`;
    const out = new Bytes(len);
    let h = 0x811c9dc5;
    for (let round = 0; round < 64; round++)
      for (let i = 0; i < text.length; i++) {
        h = Math.imul(h ^ text.charCodeAt(i) ^ round, 0x01000193) >>> 0;
        out[(i + round) % len] ^= h & 0xff;
      }
    return out;
  },
  timingSafeEqual: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
};
