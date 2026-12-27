import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;

const usedTotpCodes = new Map<string, number>();

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function base32Decode(secret: string): Uint8Array {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return new Uint8Array(out);
}

export function generateBase32Secret(byteLength = 20): string {
  return base32Encode(crypto.randomBytes(byteLength));
}

export function buildOtpAuthUri(options: {
  issuer: string;
  account: string;
  secret: string;
}): string {
  const label = `${encodeURIComponent(options.issuer)}:${encodeURIComponent(options.account)}`;
  const params = new URLSearchParams({
    secret: options.secret.toUpperCase().replace(/\s+/g, ''),
    issuer: options.issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function generateTotpCode(secret: string, timestampMs = Date.now()): string {
  const key = base32Decode(secret);
  const counter = Math.floor(timestampMs / 1000 / TOTP_PERIOD_SECONDS);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter), 0);

  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, '0');
}

function pruneExpiredReplayEntries(nowMs: number): void {
  for (const [k, exp] of usedTotpCodes.entries()) {
    if (exp <= nowMs) usedTotpCodes.delete(k);
  }
}

export function verifyTotpCode(
  secret: string,
  code: string,
  options: {
    timestampMs?: number;
    window?: number;
    usedCodes?: Set<string>;
  } = {}
): boolean {
  const normalized = String(code ?? '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;

  const nowMs = options.timestampMs ?? Date.now();
  const window = options.window ?? 1;
  const stepMs = TOTP_PERIOD_SECONDS * 1000;
  const baseStep = Math.floor(nowMs / stepMs);
  const providedBuf = Buffer.from(normalized, 'utf8');

  if (!options.usedCodes) {
    pruneExpiredReplayEntries(nowMs);
  }

  for (let delta = -window; delta <= window; delta += 1) {
    const step = baseStep + delta;
    const expected = generateTotpCode(secret, step * stepMs);
    const expectedBuf = Buffer.from(expected, 'utf8');

    if (
      expectedBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      const replayKey = `${step}:${normalized}`;
      if (options.usedCodes) {
        if (options.usedCodes.has(replayKey)) return false;
        options.usedCodes.add(replayKey);
        return true;
      }
      if (usedTotpCodes.has(replayKey)) return false;
      usedTotpCodes.set(replayKey, nowMs + (window + 2) * stepMs);
      return true;
    }
  }

  return false;
}
