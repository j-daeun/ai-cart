# AI Cart

중저가 휴대폰과 느린 네트워크에서도 상품 탐색부터 결제까지 막힘없이 이어지는 모바일 커머스 포트폴리오.
최종 목표는 AI 쇼핑 어시스턴트로 원하는 상품을 장바구니까지 담는 것이며, 1차 버전에서는 그 기반이 되는 구매 흐름을 먼저 구축했다.

## 스펙 진행 현황

| 스펙 | 이름 | 상태 | 브랜치 |
| --- | --- | --- | --- |
| S0 | Foundation | ✅ 완료 | `000-foundation` |
| **S1** | **상품 목록 무한 스크롤** | **⚠️ 구현 완료 (LCP 목표 미달)** | `001-product-list` |
| **S2** | **상품 상세** | **⚠️ 구현 완료 (TBT 목표 미달)** | `002-product-detail` |
| **S3** | **장바구니 · 주문서 · 안전한 결제** | **✅ 완료** | `003-checkout-payment` |
| **S4** | **긴 상세 이미지 분할 표시** | **✅ 완료** | `004-detail-image` |
| **S5** | **혼잡 시 대기 화면** | **⚠️ 구현 완료 (부하 테스트 일부 목표 초과)** | `005-waiting-room` |
| S6 | AI 쇼핑 어시스턴트 | 개발 예정 | — |
| **S7** | **상세 이미지 캔버스 편집기** | **✅ 완료** | `007-canvas-editor` |

## 성능 측정 결과

기준 환경: **SAMSUNG 900X3L** · 충전기 연결 · 프로덕션 빌드 · 3회 중앙값.

### S1: 상품 목록

| 지표 | 목표 | 중앙값 | 판정 |
| --- | --- | --- | --- |
| 렌더링 카드 수 (1,000개 시점) | ≤ 뷰포트 카드 수 × 3 | E2E 통과 | ✅ |
| 렌더링 카드 수 (5,000개 시점) | ≤ 뷰포트 카드 수 × 3 | E2E 통과 | ✅ |
| 뒤로가기 위치 복원 | 50번째 카드 50%+ 뷰포트 안, 재요청 0건 | E2E 통과 | ✅ |
| LCP | ≤ 2.5초 | **3.973s** (10.02 / 3.695 / 3.973) | ⚠️ 미달 — SSR fallback 환경 영향 추정 |
| CLS | ≤ 0.1 | **0** | ✅ |

### S5: 혼잡 시 대기 화면

| 지표 | 목표 | 측정값 | 판정 |
| --- | --- | --- | --- |
| retries_within_1s_of_error | 0 | **0** | ✅ |
| http_req_failed | < 10% | **0.0%** (0/597) | ✅ |
| peak_rps_pct_of_vus | < 0.50 | **0.68** | ⚠️ 초과 — constant-vus 100명 첫 사이클 클러스터링 (재시도 버스트는 0건) |
| 새로고침 순번 유지 | E2E 통과 | 통과 | ✅ |
| axe 위반 | 0건 | 0건 | ✅ |

### S7: 상세 이미지 캔버스 편집기

| 지표 | 목표 | 측정값 | 판정 |
| --- | --- | --- | --- |
| 드래그 프레임 p95 | ≤ 33ms | **17.1ms** (16.7 / 18.0 / 16.7 / 17.4) | ✅ |
| 편집 화면↔PNG 픽셀 일치 | 육안 확인 | 차이 없음 | ✅ |
| E2E 자동 테스트 | S7 테스트 전체 통과 | 46/46 ✅ (6건 미통과는 S5/S6 기존 문제) | ✅ |
| INP (부수 측정) | — | 371ms (50개 클릭, 입력 지연 328ms) | — 기록용 |

### S2: 상품 상세

| 지표 | 목표 | 중앙값 | 판정 |
| --- | --- | --- | --- |
| TBT | ≤ 200ms | **556ms** (769 / 523 / 556) | ⚠️ 미달 — React DOM + Next.js 라우터 ~350kB 파싱 비용 (TanStack은 상세 페이지에 미로드 확인) |
| INP | ≤ 200ms | 미측정 | — |
| CLS | ≤ 0.1 | **0** | ✅ |

## 로컬 실행

```bash
# 의존성 설치
npm install

# 개발 서버 (Supabase 로컬 필요)
npm run dev

# E2E 테스트 (dev 서버 실행 중)
npm run test:e2e

# 프로덕션 빌드 및 실행
npm run build
npm run start
```

## 기술 스택

- **Framework**: Next.js 16 (App Router)
- **Language**: TypeScript (strict)
- **State/Data**: TanStack Query v5 (무한 쿼리, staleTime 5분)
- **Virtualization**: TanStack React Virtual v3
- **DB**: Supabase (PostgreSQL)
- **Styling**: Tailwind CSS
- **Testing**: Playwright (E2E), Vitest (단위)

## 관련 문서

- [PRD](docs/prd.md)
- [설계서](docs/design-decisions.md)
- [ADR S1](docs/adr/001-product-list.md)
- [ADR S2](docs/adr/002-product-detail.md)
- [ADR S7](docs/adr/007-canvas-editor.md)
- [Constitution](.specify/memory/constitution.md)
