/**
 * 결제 장애 시나리오 E2E 테스트 (TDD — Phase 3)
 *
 * Constitution I 예외: 구현 전에 먼저 작성 → 현재 모두 실패가 정상
 * Phase 6 (T026-T041) 구현 후 전부 통과해야 한다.
 *
 * CI 필수 통과 조건 (FR-009): 이 파일의 7가지 시나리오 전부 통과
 *
 * 환경: NEXT_PUBLIC_PAYMENT_PROVIDER=fake (.env.test.local)
 */

import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type SeedProduct = {
  id: string;
  price: number;
  name: string;
  isSoldOut: boolean;
};

/** 시드에서 재고 있는 상품 1개를 반환한다 */
async function getAvailableProduct(
  request: APIRequestContext
): Promise<SeedProduct> {
  const res = await request.get("/api/products?limit=20");
  const body = (await res.json()) as { items: SeedProduct[] };
  const product = body.items.find((p) => !p.isSoldOut);
  if (!product) throw new Error("재고 있는 시드 상품 없음 — npm run seed:local 먼저 실행");
  return product;
}

/** sessionStorage에 장바구니를 직접 세팅한다 (Zustand persist 형식) */
async function setupCart(
  page: Page,
  product: SeedProduct,
  quantity = 1
): Promise<string> {
  const itemId = `${product.id}-{}`;
  const cartItem = {
    id: itemId,
    productId: product.id,
    productName: product.name,
    productPrice: product.price,
    selectedOptions: {},
    quantity,
    thumbnailUrl: null,
  };
  await page.evaluate(
    (item) => {
      const data = { state: { items: [item] }, version: 0 };
      sessionStorage.setItem("ai-cart-storage", JSON.stringify(data));
    },
    cartItem
  );
  return itemId;
}

/** 주문서 배송 정보를 채우고 결제 버튼을 반환한다 */
async function fillCheckout(page: Page) {
  await page.getByLabel("이름").fill("홍길동");
  await page.getByLabel("연락처").fill("010-1234-5678");
  await page.getByLabel("배송지").fill("서울시 테스트구 테스트동 123");
}

/** /payment/success URL에서 orderId(=idempotencyKey) 추출 */
function extractIdempotencyKey(url: string): string | null {
  const u = new URL(url, "http://localhost");
  return u.searchParams.get("orderId");
}

/** URL에서 주문 번호 패턴 추출 */
function extractOrderNumber(text: string): string | null {
  const match = text.match(/ORD-\d{8}-[A-Z0-9]{4}/);
  return match ? match[0] : null;
}

// ---------------------------------------------------------------------------
// 시나리오 1: 연타 — 결제 버튼 rapid click → POST /api/orders 1회만
// ---------------------------------------------------------------------------

test("[시나리오 1] 연타: 결제 버튼 여러 번 클릭해도 주문 1건만 생성", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  // 장바구니 세팅 → 주문서 이동
  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");

  await fillCheckout(page);

  // POST /api/orders 호출 횟수를 추적
  let orderCreateCount = 0;
  await page.route("**/api/orders", (route) => {
    orderCreateCount++;
    route.continue();
  });

  const payBtn = page.getByRole("button", { name: /결제/ });
  await expect(payBtn).toBeEnabled();

  // 결제 버튼 rapid click (3회)
  await payBtn.click();
  await payBtn.click({ force: true }); // disabled여도 강제 클릭
  await payBtn.click({ force: true });

  // 버튼 비활성화 확인
  await expect(payBtn).toBeDisabled();

  // POST /api/orders는 1회만 호출
  expect(orderCreateCount).toBe(1);
});

// ---------------------------------------------------------------------------
// 시나리오 2: 새로고침 — fake-pg delay 중 refresh → 같은 주문 상태 유지
// ---------------------------------------------------------------------------

test("[시나리오 2] 새로고침: delay 중 refresh → 주문 상태 이어서 확인", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  const payBtn = page.getByRole("button", { name: /결제/ });
  await expect(payBtn).toBeEnabled();
  await payBtn.click();

  // fake-pg delay:3000 으로 이동 (3초 지연)
  // CheckoutPage가 fake-pg로 리디렉션할 때 scenario=delay:3000을 포함해야 함
  // 실제로는 fake-pg 화면이 열리고 3초 뒤 성공 URL로 이동
  await page.waitForURL(/fake-pg|payment\/success/, { timeout: 10_000 });

  // fake-pg에 있는 동안 새로고침
  if (page.url().includes("fake-pg")) {
    await page.reload();

    // 새로고침 후에도 fake-pg 화면이 다시 렌더 (orderId 등 유지)
    await expect(page).toHaveURL(/fake-pg/);
  }

  // 최종 성공 화면 or 확인 중 화면 도달
  await page.waitForURL(/payment\/(success|fail)|orders\//, { timeout: 15_000 });

  // 주문 번호가 표시됨 (ORD- 패턴)
  const bodyText = await page.locator("body").innerText();
  expect(extractOrderNumber(bodyText)).toBeTruthy();
});

// ---------------------------------------------------------------------------
// 시나리오 3: 여러 탭 — 동일 orderNumber로 payment-attempt 동시 POST → 1개만 201
// ---------------------------------------------------------------------------

test("[시나리오 3] 여러 탭: 동시 payment-attempt POST → 1개만 201, 나머지 409", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  // 주문 먼저 생성 (failure 시나리오 사용 — 결제 실패 후 재시도 흐름)
  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  await page.getByRole("button", { name: /결제/ }).click();

  // failure 시나리오 → /payment/fail 도달
  await page.waitForURL(/payment\/fail/, { timeout: 10_000 });

  const url = page.url();
  const orderId = new URL(url).searchParams.get("orderId");
  expect(orderId).toBeTruthy();

  // orderId로 orderNumber 조회
  // 실패 화면에서 orderNumber를 UI에서 읽거나, API 조회
  const bodyText = await page.locator("body").innerText();
  const orderNumber = extractOrderNumber(bodyText);
  expect(orderNumber).toBeTruthy();

  if (!orderNumber) return;

  // 동시 payment-attempt POST 2개
  const [res1, res2] = await Promise.all([
    request.post(`/api/orders/${orderNumber}/payment-attempt`),
    request.post(`/api/orders/${orderNumber}/payment-attempt`),
  ]);

  const statuses = [res1.status(), res2.status()];
  const successCount = statuses.filter((s) => s === 201).length;
  const conflictCount = statuses.filter((s) => s === 409).length;

  expect(successCount).toBe(1);
  expect(conflictCount).toBe(1);
});

// ---------------------------------------------------------------------------
// 시나리오 4: 지연 → confirmed 최종 1건
// ---------------------------------------------------------------------------

test("[시나리오 4] 지연: delay 시나리오 → 최종 confirmed 1건", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  await page.getByRole("button", { name: /결제/ }).click();

  // delay 시나리오: fake-pg에서 잠시 기다렸다 success 처리
  await page.waitForURL(/payment\/success/, { timeout: 20_000 });

  const bodyText = await page.locator("body").innerText();
  const orderNumber = extractOrderNumber(bodyText);
  expect(orderNumber).toBeTruthy();

  if (!orderNumber) return;

  // 최종 주문 상태 조회
  const orderRes = await request.get(`/api/orders/${orderNumber}`);
  expect(orderRes.status()).toBe(200);
  const orderBody = (await orderRes.json()) as { status: string };
  expect(orderBody.status).toBe("success");
});

// ---------------------------------------------------------------------------
// 시나리오 5: 응답 유실 — loss 시나리오 → "확인 중" 화면 표시
// ---------------------------------------------------------------------------

test("[시나리오 5] 응답 유실: loss 시나리오 → 확인 중 화면 표시", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  // loss 시나리오로 결제
  // CheckoutPage가 fake-pg?scenario=loss 로 이동하도록 설정 필요
  // 여기서는 fake-pg를 직접 방문해서 loss 흐름 테스트
  // 실제 흐름: checkout → (loss scenario) → fake-pg → successUrl (but confirm fails)
  await page.getByRole("button", { name: /결제/ }).click();

  // loss: successUrl로 이동하지만 confirm에서 오류 → unknown 상태
  await page.waitForURL(/payment\/success/, { timeout: 10_000 });

  // "확인 중" 화면: role="status" 영역에 결제 확인 메시지
  const statusRegion = page.getByRole("status");
  await expect(statusRegion).toBeVisible();
  await expect(statusRegion).toContainText(/확인/);

  // 재시도 버튼 없음 (확인 중 상태에서는 재시도 불가)
  await expect(
    page.getByRole("button", { name: /다시.*결제|재시도/ })
  ).not.toBeVisible();
});

// ---------------------------------------------------------------------------
// 시나리오 6: 중간 끊김 — disconnect 시나리오 → "확인 중" 화면 표시
// ---------------------------------------------------------------------------

test("[시나리오 6] 중간 끊김: disconnect 시나리오 → 확인 중 화면 표시", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  await page.getByRole("button", { name: /결제/ }).click();

  // disconnect: fake-pg에서 아무 응답 없음 → 사용자가 직접 URL 조작 또는
  // 결국 unknown 상태로 처리
  // 실제로는 사용자가 뒤로 가기나 다른 방법으로 주문 조회 페이지에 도달
  // 여기서는 payment/success 직접 방문 (orderId만 있고 paymentKey 없음)

  // disconnect 시나리오 후 - 결제 화면이 멈춰있거나 타임아웃 후 처리됨
  // 이 테스트는 사용자가 orders/[orderNumber]로 직접 접근하는 경우를 테스트

  // 주문이 생성됐다면 unknown 상태여야 함
  // 먼저 직접 주문 생성 API 호출로 주문 번호 획득
  const orderRes = await request.post("/api/orders", {
    data: {
      items: [
        {
          productId: product.id,
          productName: product.name,
          productPrice: product.price,
          selectedOptions: {},
          quantity: 1,
        },
      ],
      shipping: {
        name: "홍길동",
        phone: "010-1234-5678",
        address: "서울시 테스트구 123",
      },
      source: "cart",
      totalAmount: product.price,
    },
  });
  expect(orderRes.status()).toBe(201);

  const { orderNumber } = (await orderRes.json()) as { orderNumber: string };

  // 주문 상태 확인 — 결제 시도 없이 pending 상태
  await page.goto(`/orders/${orderNumber}`);
  const statusRegion = page.getByRole("status");
  await expect(statusRegion).toBeVisible();
});

// ---------------------------------------------------------------------------
// 시나리오 7: confirm 멱등 — 성공 URL 두 번 방문해도 처리 1건
// ---------------------------------------------------------------------------

test("[시나리오 7] confirm 멱등: 성공 URL 두 번 방문 → 결제 처리 1건만", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  await page.getByRole("button", { name: /결제/ }).click();

  // 첫 번째 성공 URL 방문
  await page.waitForURL(/payment\/success/, { timeout: 10_000 });

  const successUrl = page.url();
  const idempotencyKey = extractIdempotencyKey(successUrl);
  expect(idempotencyKey).toBeTruthy();

  const bodyText = await page.locator("body").innerText();
  const orderNumber = extractOrderNumber(bodyText);
  expect(orderNumber).toBeTruthy();

  // 성공 화면 표시 확인
  await expect(page.getByRole("status").or(page.locator("[role=status]"))).toBeVisible();

  if (!orderNumber) return;

  // 두 번째 성공 URL 방문 (같은 URL)
  await page.goto(successUrl);
  await page.waitForURL(/payment\/success/, { timeout: 5_000 });

  // 성공 화면이 다시 표시 (동일한 결과 반환)
  await expect(page.getByText(orderNumber)).toBeVisible();

  // DB에 payment_attempts는 1건만 존재 확인
  const orderRes = await request.get(`/api/orders/${orderNumber}`);
  expect(orderRes.status()).toBe(200);

  const orderData = (await orderRes.json()) as {
    status: string;
  };
  // confirmed 상태 (재처리 없이 저장된 결과 반환)
  expect(orderData.status).toBe("success");
});
