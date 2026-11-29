# Cart Store Contract: 장바구니 상태 관리 (S3)

**Date**: 2026-11-29
**Branch**: `003-checkout-payment`

---

## 개요

장바구니 상태는 Zustand 스토어 + `persist` 미들웨어(sessionStorage)로 관리한다.
서버에 저장하지 않으며, 브라우저 세션 종료 시 초기화된다.

---

## 스토어 인터페이스

```typescript
// src/lib/cart/store.ts (인터페이스 정의)

interface CartStore {
  // 상태
  items: CartItem[];

  // 액션
  addItem(input: AddCartItemInput): void;
  updateQuantity(itemId: string, quantity: number): void;
  removeItem(itemId: string): void;
  removeItems(itemIds: string[]): void;
  clearAll(): void;
}
```

---

## 액션 명세

### `addItem(input: AddCartItemInput): void`

새 상품을 장바구니에 추가한다.

**ItemId 계산**:
```
itemId = `${input.productId}-${stableStringify(sortedKeys(input.selectedOptions))}`
```
- `selectedOptions` 키를 알파벳 순 정렬 후 JSON 직렬화
- 동일 상품 + 동일 옵션 조합 = 동일 `itemId`

**동작 규칙**:
- 동일 `itemId`가 이미 있으면 → 수량 합산 (replace 아님)
- 없으면 → 새 항목 추가

**사전 조건**: `input.quantity ≥ 1`

---

### `updateQuantity(itemId: string, quantity: number): void`

지정 항목의 수량을 변경한다.

**동작 규칙**:
- `quantity ≥ 1` → 해당 항목 수량 업데이트
- `quantity ≤ 0` → `removeItem(itemId)` 호출과 동일
- `itemId`가 없으면 → 무시 (noop)

---

### `removeItem(itemId: string): void`

지정 항목을 장바구니에서 제거한다.

**동작 규칙**:
- `itemId`가 없으면 → 무시 (noop)

---

### `removeItems(itemIds: string[]): void`

여러 항목을 한 번에 제거한다. 결제 성공 후 주문에 포함된 항목만 제거할 때 사용.

**동작 규칙**:
- `itemIds`가 비어 있으면 → 무시 (noop)
- 목록에 없는 항목 ID는 무시

**사용 시점**:
- 장바구니 경로 결제 성공 → 주문 항목의 `itemId` 목록으로 호출
- 바로 구매 경로 결제 성공 → 호출하지 않음 (장바구니 불변)

---

### `clearAll(): void`

장바구니 전체를 비운다. sessionStorage에서도 제거.

---

## 파생 계산 (셀렉터)

스토어에 저장하지 않고 필요 시 계산:

```typescript
// 총 금액
const totalAmount = items.reduce((sum, item) => sum + item.productPrice * item.quantity, 0);

// 총 수량
const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);

// 장바구니 비어 있음 여부
const isEmpty = items.length === 0;
```

---

## sessionStorage 구성

| 항목 | 값 |
|------|-----|
| 저장소 타입 | `sessionStorage` |
| 키 이름 | `ai-cart-storage` |
| 직렬화 | JSON (Zustand persist 기본값) |
| 세션 종료 시 | 자동 삭제 |
| 하이드레이션 | 클라이언트 마운트 시 sessionStorage → 스토어로 복원 |

**SSR 주의사항**: 서버에서는 sessionStorage 접근 불가. Zustand `persist`의 `skipHydration: true` 옵션 사용 후 클라이언트에서 `useHydration()` 패턴으로 처리.

---

## 바로 구매 흐름 (장바구니 비사용)

바로 구매("구매" 버튼) 시 URL 파라미터로 checkout 직접 전달:

```
/checkout?source=direct&productId=X&optionKey1=Y&optionKey2=Z&quantity=1
```

- 장바구니 스토어 읽기/쓰기 없음
- checkout 페이지가 searchParams에서 항목 구성
- 결제 성공 후 `removeItems()` 호출하지 않음

---

## 테스트 고려사항

- `addItem` 중복 처리: 같은 항목 두 번 → 수량 2개
- `updateQuantity(id, 0)`: 항목 삭제와 동일
- `removeItems(['id1', 'id2'])`: 두 항목만 제거, 나머지 유지
- sessionStorage 직렬화/역직렬화: CartItem 타입 보존 여부
- SSR hydration: 초기 렌더 시 `[]`이다가 hydration 후 sessionStorage 값으로 교체 — layout shift 없음 확인
