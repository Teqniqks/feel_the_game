const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const attemptsByKey = new Map<string, number[]>();

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'local';
}

function getRecentAttempts(key: string, nowMs: number): number[] {
  const list = attemptsByKey.get(key) ?? [];
  const cutoff = nowMs - WINDOW_MS;
  const recent = list.filter((ts) => ts > cutoff);
  if (recent.length > 0) {
    attemptsByKey.set(key, recent);
  } else {
    attemptsByKey.delete(key);
  }
  return recent;
}

export function checkLoginRateLimit(
  key: string,
  nowMs = Date.now()
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const recent = getRecentAttempts(key, nowMs);
  if (recent.length >= MAX_ATTEMPTS) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + WINDOW_MS - nowMs) / 1000)
    );
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }
  return {
    allowed: true,
    remaining: MAX_ATTEMPTS - recent.length,
    retryAfterSeconds: 0,
  };
}

export function recordFailedLogin(key: string, nowMs = Date.now()): void {
  const recent = getRecentAttempts(key, nowMs);
  recent.push(nowMs);
  attemptsByKey.set(key, recent);
}

export function clearLoginFailures(key: string): void {
  attemptsByKey.delete(key);
}
