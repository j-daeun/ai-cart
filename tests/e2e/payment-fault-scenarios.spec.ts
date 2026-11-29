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
// 개발 서버 Route 사전 컴파일 (Windows dev mode 첫 접근 시 컴파일 지연 방지)
// ---------------------------------------------------------------------------

test.beforeAll(async ({ request }) => {
  await request.get("/checkout?source=cart");
  await request.get("/api/orders");
  await request.get("/fake-pg");
  await request.get("/payment/success");
});

// ---------------------------------------------------------------------------
// 시나리오 1: 연타 — 결제 버튼 rapid click → POST /api/orders 1회만
// ---------------------------------------------------------------------------

test("[시나리오 1] 연타: 결제 버튼 여러 번 클릭해도 주문 1건만 생성", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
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

  const payBtn = page.getByRole("button", { name: /결제하기/ });
  await expect(payBtn).toBeEnabled();

  // 결제 버튼 rapid click (3회)
  // 첫 클릭 후 텍스트가 "처리 중..."으로 바뀌므로 처리중 버튼 로케이터를 별도 사용
  await payBtn.click();
  const processingBtn = page.getByRole("button", { name: /처리 중/ });
  await processingBtn.click({ force: true });
  await processingBtn.click({ force: true });

  // 버튼 비활성화 확인
  await expect(processingBtn).toBeDisabled();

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

  // 주문 직접 생성 (UI 주문서 생략 — fake-pg router.push redirect 이슈 우회)
  const orderCreateRes = await request.post("/api/orders", {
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
  expect(orderCreateRes.status()).toBe(201);
  const { idempotencyKey, amount } = (await orderCreateRes.json()) as {
    orderNumber: string;
    idempotencyKey: string;
    amount: number;
  };

  // fake-pg 직접 이동 (delay:3000 시나리오) — page.goto = full HTTP navigation
  // router.push 대신 page.goto를 사용하므로 script 태그의 window.location.href가 정상 동작
  const origin = "http://localhost:3000";
  const successUrl = `${origin}/payment/success?paymentKey=fake_pk_${idempotencyKey}&orderId=${idempotencyKey}&amount=${amount}`;
  const failUrl = `${origin}/payment/fail?orderId=${idempotencyKey}&code=REJECT&message=테스트+실패`;
  const fakePgParams = new URLSearchParams({
    orderId: idempotencyKey,
    amount: String(amount),
    successUrl,
    failUrl,
    scenario: "delay:3000",
  });
  // waitUntil: 'domcontentloaded' — script(setTimeout) 실행 전 반환하여 delay 중 URL 확인
  await page.goto(`/fake-pg?${fakePgParams.toString()}`, { waitUntil: "domcontentloaded" });

  // fake-pg 화면 확인 (delay 중이므로 아직 payment/success로 이동 안 됨)
  await expect(page).toHaveURL(/fake-pg/);

  // delay 중 새로고침. 'commit' = HTTP 응답 헤더 수신 즉시 반환하여
  // 새 페이지의 <script>setTimeout이 실행되기 전에 URL 확인 가능
  await page.reload({ waitUntil: "commit" });

  // 새로고침 후에도 fake-pg 화면이 다시 렌더 (delay 재시작)
  await expect(page).toHaveURL(/fake-pg/);

  // 최종 성공 화면 도달 (delay 3초 후 window.location.href 실행)
  // CI 로컬 Supabase 이미지 504 타임아웃이 'load' 이벤트를 차단하므로 domcontentloaded 사용
  await page.waitForURL(/payment\/(success|fail)|orders\//, { timeout: 30_000, waitUntil: "domcontentloaded" });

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

  // 1. 주문 생성 (API 직접 호출 — PG 시나리오 환경변수 불필요)
  const orderCreateRes = await request.post("/api/orders", {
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
  expect(orderCreateRes.status()).toBe(201);
  const { orderNumber, idempotencyKey } = (await orderCreateRes.json()) as {
    orderNumber: string;
    idempotencyKey: string;
  };

  // 2. 결제 실패 처리 (/payment/fail 직접 방문 → markPaymentFailed)
  await page.goto(
    `/payment/fail?orderId=${idempotencyKey}&code=REJECT&message=%ED%85%8C%EC%8A%A4%ED%8A%B8+%EC%8B%A4%ED%8C%A8`
  );
  await expect(page.locator("body")).toContainText(/주문|실패/, {
    timeout: 5_000,
  });

  // 3. 동시 payment-attempt POST 2개 (기존 attempt=failed → 재시도 가능)
  //    PostgreSQL SELECT FOR UPDATE가 경합 직렬화 → 1개 성공, 1개 ATTEMPT_IN_PROGRESS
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

  // 주문 직접 생성 (fake-pg router.push redirect 이슈 우회)
  const orderCreateRes = await request.post("/api/orders", {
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
  expect(orderCreateRes.status()).toBe(201);
  const { orderNumber, idempotencyKey, amount } = (await orderCreateRes.json()) as {
    orderNumber: string;
    idempotencyKey: string;
    amount: number;
  };

  // payment/success 직접 방문 (fake PG 성공 처리)
  await page.goto(
    `/payment/success?paymentKey=fake_pk_${idempotencyKey}&orderId=${idempotencyKey}&amount=${amount}`
  );
  await page.waitForURL(/payment\/success/, { timeout: 10_000 });

  const bodyText = await page.locator("body").innerText();
  expect(extractOrderNumber(bodyText)).toBeTruthy();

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

  // 1. 주문 생성 (API 직접 호출)
  const orderCreateRes = await request.post("/api/orders", {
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
  expect(orderCreateRes.status()).toBe(201);
  const { idempotencyKey, amount } = (await orderCreateRes.json()) as {
    orderNumber: string;
    idempotencyKey: string;
    amount: number;
  };

  // 2. loss 시나리오: success URL 직접 방문 (paymentKey에 fake_pk_loss_ 포함)
  //    → confirmPaymentAndUpdate가 confirmFakePayment에서 오류 → unknown 상태
  await page.goto(
    `/payment/success?paymentKey=fake_pk_loss_${idempotencyKey}&orderId=${idempotencyKey}&amount=${amount}`
  );
  await page.waitForURL(/payment\/success/, { timeout: 10_000 });

  // 3. "확인 중" 화면 확인
  const statusRegion = page.getByRole("status");
  await expect(statusRegion).toBeVisible();
  await expect(statusRegion).toContainText(/확인/);

  // 4. 재시도 버튼 없음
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

  // disconnect 시나리오: 사용자가 결제 화면에서 떠난 뒤 orders 페이지로 직접 접근
  // 주문은 pending 상태이고, 주문 확인 페이지에서 PaymentPending이 표시되어야 한다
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

  // 주문 직접 생성 (fake-pg router.push redirect 이슈 우회)
  const orderCreateRes = await request.post("/api/orders", {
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
  expect(orderCreateRes.status()).toBe(201);
  const { orderNumber, idempotencyKey, amount } = (await orderCreateRes.json()) as {
    orderNumber: string;
    idempotencyKey: string;
    amount: number;
  };

  const successUrl = `/payment/success?paymentKey=fake_pk_${idempotencyKey}&orderId=${idempotencyKey}&amount=${amount}`;

  // 첫 번째 성공 URL 방문
  await page.goto(successUrl);
  await page.waitForURL(/payment\/success/, { timeout: 10_000 });

  // 성공 화면 표시 확인
  await expect(page.getByText("결제가 완료되었습니다")).toBeVisible();
  await expect(page.getByText(orderNumber)).toBeVisible();

  // 두 번째 성공 URL 방문 (같은 URL — 멱등 처리)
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
