# S5 대기 화면 — 측정 결과

**스펙**: 005-waiting-room | **측정 환경**: 로컬 prod 빌드 + 로컬 Supabase | **도구**: k6

> 이 파일은 Checkpoint B 이후 실제 측정값으로 채워진다.

---

## 측정 환경

| 항목 | 값 |
|---|---|
| 기기 | SAMSUNG 900X3L |
| OS | Windows 10 |
| 빌드 | `npm run build && npm run start` |
| Supabase | 로컬 (`npx supabase start`) |
| k6 버전 | (측정 후 기입) |
| 측정일 | (측정 후 기입) |

---

## SC-001: 재시도 분산 (k6, 100 VU)

| 항목 | 목표 | 측정값 | 결과 |
|---|---|---|---|
| peak_rps_pct_of_vus | < 0.50 | (미측정) | — |
| 재조회 1초 이내 비율 | 가능한 낮게 | (미측정) | — |

```
k6 run scripts/load-test-queue.js \
  --out json=docs/measurements/005-waiting-room-raw.json
```

---

## 측정 원본

원본 JSON: `docs/measurements/005-waiting-room-raw.json` (측정 후 생성)
