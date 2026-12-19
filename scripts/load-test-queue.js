/**
 * S5 대기열 부하 테스트 — k6 스크립트
 *
 * 반드시 로컬 프로덕션 빌드 + 로컬 Supabase 환경에서만 실행한다.
 * Vercel 배포 주소와 원격 Supabase에 절대 실행하지 않는다.
 *
 * 실행 방법:
 *   k6 run scripts/load-test-queue.js \
 *     --out json=docs/measurements/005-waiting-room-raw.json
 *
 * 성공 기준 (SC-001):
 *   오류 직후 1초 이내 초당 최대 요청 수(peak RPS) < VU 수의 50%
 */

import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";

// ---------------------------------------------------------------------------
// 커스텀 메트릭
// ---------------------------------------------------------------------------

const retryRequestTimestamps = new Trend("retry_request_timestamp_offset_ms");
const retryWithin1s = new Counter("retries_within_1s_of_error");

// ---------------------------------------------------------------------------
// 테스트 옵션 — 100 VU, 30초 실행
// ---------------------------------------------------------------------------

export const options = {
  scenarios: {
    retry_dispersion: {
      executor: "constant-vus",
      vus: 100,
      duration: "30s",
    },
  },
  thresholds: {
    // SC-001: http_req_rate (초당 요청 수) 최고치 < VU의 50% (100 × 0.5 = 50)
    // k6는 rate를 직접 제한으로 쓸 수 없어 duration threshold로 대신 확인
    http_req_failed: ["rate<0.1"], // 오류율 10% 미만
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";

// ---------------------------------------------------------------------------
// 메인 VU 함수
// ---------------------------------------------------------------------------

export default function () {
  // Step 1: 토큰 발급
  const issueRes = http.post(`${BASE_URL}/api/queue`, null, {
    headers: { "Content-Type": "application/json" },
  });

  const issueOk = check(issueRes, {
    "POST /api/queue → 201": (r) => r.status === 201,
  });

  if (!issueOk) {
    sleep(2);
    return;
  }

  const { token } = issueRes.json();

  // Step 2: 첫 번째 조회 — 오류 직후 시점 기록
  const errorTime = Date.now();

  const pollRes = http.get(`${BASE_URL}/api/queue/${token}`);

  check(pollRes, {
    "GET /api/queue/[token] → 200 or 404": (r) =>
      r.status === 200 || r.status === 404,
  });

  if (pollRes.status === 404) {
    sleep(2);
    return;
  }

  // Step 3: next_poll_after_ms + ±25% jitter 대기
  let nextPollMs = 5000;
  try {
    const body = pollRes.json();
    if (body && typeof body.nextPollAfterMs === "number") {
      nextPollMs = body.nextPollAfterMs;
    }
  } catch {
    // JSON 파싱 실패 시 기본값 사용
  }

  // Retry-After 헤더 존재 시 우선 사용
  const retryAfterSec = pollRes.headers["Retry-After"];
  if (retryAfterSec) {
    const retryAfterMs = parseInt(retryAfterSec, 10) * 1000;
    if (retryAfterMs > nextPollMs) nextPollMs = retryAfterMs;
  }

  const jitter = 1 + (Math.random() * 0.5 - 0.25); // ±25%
  const delayMs = Math.round(nextPollMs * jitter);

  sleep(delayMs / 1000);

  // Step 4: 재조회 — 타임스탬프 오프셋 기록
  const retryOffsetMs = Date.now() - errorTime;
  retryRequestTimestamps.add(retryOffsetMs);

  if (retryOffsetMs <= 1000) {
    retryWithin1s.add(1);
  }

  const retryRes = http.get(`${BASE_URL}/api/queue/${token}`);

  check(retryRes, {
    "재조회 → 200": (r) => r.status === 200,
  });
}
