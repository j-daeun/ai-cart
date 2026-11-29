# Contract: 부하 테스트 스크립트

**File**: `scripts/load-test-queue.js` (k6 스크립트)
**Date**: 2026-11-29
**도구**: k6 (로컬 설치 필요: https://k6.io)

---

## 실행 조건

**반드시** 로컬 프로덕션 빌드 + 로컬 Supabase에서만 실행한다.
Vercel 배포 주소와 원격 Supabase에 절대 실행하지 않는다.

```bash
# 1. 로컬 Supabase 실행
npx supabase start

# 2. 프로덕션 빌드
npm run build

# 3. 프로덕션 서버 실행
npm run start

# 4. 부하 테스트 실행 (다른 터미널)
k6 run scripts/load-test-queue.js --out json=docs/measurements/005-waiting-room-raw.json
```

---

## 시나리오 1: 재시도 분산 측정

**목적**: 100명의 가상 사용자가 동시에 오류를 받고 재시도할 때 시점이 흩어지는지 측정.

**VU 수**: 100
**시나리오**:
1. 각 VU가 `POST /api/queue`로 토큰 발급
2. `GET /api/queue/[token]`으로 첫 조회 (서버는 429 반환하도록 설정)
3. `next_poll_after_ms` + jitter 적용 후 재조회
4. 각 VU의 재조회 타임스탬프 기록

**측정 항목**:
- `http_reqs`: 초당 요청 수 (peak RPS)
- 재조회 타임스탬프 분포 (버킷: 1초 단위, 10초 범위)
- 오류 발생 후 1초 이내 peak RPS가 VU 수의 50% 미만인지 확인

---

## 시나리오 2: 순번 유지 (새로고침 시뮬레이션)

**목적**: 토큰 재사용 시 같은 순번이 반환되는지 확인.

**VU 수**: 10
**시나리오**:
1. 토큰 발급
2. 첫 번째 조회 → position 기록
3. 1초 대기 (새로고침 시뮬레이션)
4. 같은 토큰으로 재조회
5. position이 동일하거나 더 작은지(queue progress) 확인

---

## 측정 결과 형식 (`docs/measurements/005-waiting-room.json`)

```json
{
  "spec": "005-waiting-room",
  "date": "YYYY-MM-DD",
  "build": "production",
  "environment": "local",
  "tool": "k6",
  "k6_version": "x.x.x",
  "scenarios": {
    "retry_dispersion": {
      "vus": 100,
      "runs": [
        {
          "peak_rps_within_1s_of_error": 32,
          "peak_rps_pct_of_vus": 0.32,
          "retry_distribution_seconds": [32, 28, 19, 11, 6, 4]
        }
      ],
      "median_peak_rps_pct": 0.32,
      "pass": true,
      "threshold": "peak_rps_pct_of_vus < 0.50"
    }
  },
  "success_criteria": {
    "SC-001": { "result": "pass", "value": 0.32 }
  }
}
```
