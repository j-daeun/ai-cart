/**
 * Exponential backoff with jitter for queue error retry
 * K7 선정안: initial=2000ms, multiplier=2×, max=30000ms, jitter ±20%
 * FR-006: 오류 응답 시 지수 백오프 + 무작위 지연 적용
 */
export function calcBackoffDelay(attempt: number): number {
  const INITIAL_BACKOFF_MS = 2000;
  const MULTIPLIER = 2;
  const MAX_BACKOFF_MS = 30000;

  const base = Math.min(
    INITIAL_BACKOFF_MS * Math.pow(MULTIPLIER, attempt),
    MAX_BACKOFF_MS
  );

  // ±20% jitter: base × (0.80 ~ 1.20)
  const jitterFactor = 1 + (Math.random() * 0.4 - 0.2);
  return Math.round(base * jitterFactor);
}
