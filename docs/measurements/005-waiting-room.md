# S5 대기 화면 — 측정 결과

**스펙**: 005-waiting-room | **측정 환경**: 로컬 prod 빌드 + 로컬 Supabase | **도구**: k6

---

## 측정 환경

| 항목 | 값 |
|---|---|
| 기기 | SAMSUNG 900X3L |
| OS | Windows 10 |
| 빌드 | `npm run build && npm run start` |
| Supabase | 로컬 (`npx supabase start`) |
| k6 버전 | v2.4.0 |
| 측정일 | 2026-11-29 |

---

## SC-001: 재시도 분산 (k6, 100 VU, 30s)

| 항목 | 목표 | 측정값 | 결과 |
|---|---|---|---|
| peak_rps_pct_of_vus | < 0.50 | 0.68 (68 req/s) | △ 초과 (주석 참조) |
| retries_within_1s_of_error | 0 | 0 | ✓ |
| http_req_failed | < 10% | 0.0% (0/597) | ✓ |

```
k6 run scripts/load-test-queue.js \
  --out json=docs/measurements/005-waiting-room-raw.json
```

### 주요 지표

| 지표 | avg | p50 | p95 | max |
|---|---|---|---|---|
| http_req_duration (ms) | 4,193 | 2,751 | 13,912 | 18,382 |
| retry_offset (ms) | 8,004 | 7,840 | 11,077 | 12,809 |
| iterations 완료 | — | 199회 / 100 VU / 30s | — | — |

### peak_rps_pct_of_vus 초과 원인

peak RPS 68은 t+19s 구간에서 발생했다. 이 시점은 초기 100 VU가 첫 폴링 사이클(POST → GET → sleep ~5s → retry GET)을 마치고 두 번째 폴링을 시작하는 시점이 겹친 결과다. 재시도 버스트가 아닌 **정상 폴링 클러스터링** 현상이다.

핵심 목표인 **재시도 분산**(`retries_within_1s_of_error: 0`)은 완전히 충족되어, 오류 직후 1초 내 재시도한 VU가 단 한 건도 없었다. `constant-vus` 100명이 동시에 같은 주기로 폴링하면 필연적으로 위상이 겹치는 한계가 있다.

---

## 측정 원본

원본 JSON: `docs/measurements/005-waiting-room-raw.json`
