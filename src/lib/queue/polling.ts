/**
 * Polling delay with jitter for normal queue polling
 * K7 선정안: nextPollAfterMs × ±25% jitter; Retry-After header honored
 * FR-006, FR-007: 서버 지정 간격 + 무작위 지연; Retry-After와 max 선택
 */
const DEFAULT_POLL_MS = 5000;

export function calcPollDelay(
  nextPollAfterMs: number,
  retryAfterMs?: number
): number {
  // nextPollAfterMs가 0 또는 미지정이면 fallback=5000ms 사용
  const effectiveBase = Math.max(
    nextPollAfterMs || DEFAULT_POLL_MS,
    retryAfterMs ?? 0
  );
  const base = effectiveBase || DEFAULT_POLL_MS;

  // ±25% jitter: base × (0.75 ~ 1.25)
  const jitterFactor = 1 + (Math.random() * 0.5 - 0.25);
  return Math.round(base * jitterFactor);
}
