/**
 * "확인 중" 상태 E2E 테스트 (TDD — Phase 3)
 *
 * Constitution I 예외: 구현 전에 먼저 작성 → 현재 모두 실패가 정상
 * Phase 6 (T036) 구현 후 전부 통과해야 한다.
 *
 * 환경: NEXT_PUBLIC_PAYMENT_PROVIDER=fake (.env.test.local)
 */

import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import crypto from "crypto";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type SeedProduct = {
  id: string;
  price: number;
  name: string;
  isSoldOut: boolean;
};

async function getAvailableProduct(
  request: APIRequestContext
): Promise<SeedProduct> {
  const res = await request.get("/api/products?limit=20");
  const body = (await res.json()) as { items: SeedProduct[] };
  const product = body.items.find((p) => !p.isSoldOut);
  if (!product)
    throw new Error("재고 있는 시드 상품 없음 — npm run seed:local 먼저 실행");
  return product;
}

async function setupCart(page: Page, product: SeedProduct) {
  const cartItem = {
    id: `${product.id}-{}`,
    productId: product.id,
    productName: product.name,
    productPrice: product.price,
    selectedOptions: {},
    quantity: 1,
    thumbnailUrl: null,
  };
  await page.evaluate((item) => {
    const data = { state: { items: [item] }, version: 0 };
    sessionStorage.setItem("ai-cart-storage", JSON.stringify(data));
  }, cartItem);
}

async function fillCheckout(page: Page) {
  await page.getByLabel("이름").fill("홍길동");
  await page.getByLabel("연락처").fill("010-1234-5678");
  await page.getByLabel("배송지").fill("서울시 테스트구 테스트동 123");
}

function extractOrderNumber(text: string): string | null {
  const match = text.match(/ORD-\d{8}-[A-Z0-9]{4}/);
  return match ? match[0] : null;
}

/** HMAC-SHA256 서명 생성 (Toss 웹훅 형식) */
function signWebhook(body: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(body).digest("base64");
}

// ---------------------------------------------------------------------------
// 시나리오 1: loss 시나리오 → "확인 중" 화면 표시 + 재시도 버튼 없음
// ---------------------------------------------------------------------------

test("[시나리오 1] loss 시나리오 → 확인 중 화면 표시 + 재시도 버튼 없음", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  // loss: successUrl로 이동하지만 confirm에서 unknown 상태
  await page.getByRole("button", { name: /결제/ }).click();
  await page.waitForURL(/payment\/success/, { timeout: 10_000 });

  // "확인 중" 화면 (PaymentPending 컴포넌트)
  const statusRegion = page.getByRole("status");
  await expect(statusRegion).toBeVisible();
  await expect(statusRegion).toContainText(/확인하고 있습니다/);

  // 재시도 버튼 없음 (spec: 확인 중 상태에서는 재시도 금지)
  await expect(
    page.getByRole("button", { name: /다시.*결제|재시도/ })
  ).not.toBeVisible();

  // 주문 번호 링크 표시됨
  const bodyText = await page.locator("body").innerText();
  expect(extractOrderNumber(bodyText)).toBeTruthy();
});

// ---------------------------------------------------------------------------
// 시나리오 2: 60초 경과 후 "확인 중" 문구 변경
// ---------------------------------------------------------------------------

test("[시나리오 2] 60초 경과 → 확인 중 문구 변경", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  await page.getByRole("button", { name: /결제/ }).click();
  await page.waitForURL(/payment\/success/, { timeout: 10_000 });

  // "확인 중" 화면 도달 확인
  const statusRegion = page.getByRole("status");
  await expect(statusRegion).toBeVisible();

  // 초기 문구 확인
  await expect(statusRegion).toContainText(/확인하고 있습니다/);

  // 60초 가상 시간 진행 (fake timer)
  await page.evaluate(() => {
    // PaymentPending이 setTimeout(60000)을 사용하므로 fake timer로 건너뜀
    // Vitest fake timer와는 달리, Playwright에서는 Date/setTimeout을 직접 조작
    // window.__playwright_fake_time을 통해 컴포넌트가 60s 경과 처리하도록 트리거
    // 실제 구현에서는 컴포넌트가 이 메커니즘을 지원해야 함
    const event = new CustomEvent("__testFastForward", { detail: { ms: 60_000 } });
    window.dispatchEvent(event);
  });

  // 60초 후 문구 확인 (spec 명시 텍스트)
  await expect(statusRegion).toContainText(
    /아직 확인하지 못했습니다/,
    { timeout: 5_000 }
  );
  await expect(statusRegion).toContainText(/같은 주문으로 다시 결제하지 마세요/);
});

// ---------------------------------------------------------------------------
// 시나리오 3: "확인 중" 상태 + payment-attempt POST → 409
// ---------------------------------------------------------------------------

test("[시나리오 3] 확인 중 상태에서 payment-attempt POST → 409 거부", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  // 직접 API로 주문 생성 → unknown 상태 시뮬레이션
  const createRes = await request.post("/api/orders", {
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
  expect(createRes.status()).toBe(201);

  const { orderNumber, idempotencyKey } = (await createRes.json()) as {
    orderNumber: string;
    idempotencyKey: string;
  };

  // payment_attempts 상태를 'unknown'으로 업데이트하기 위해
  // loss 시나리오로 confirm 호출 (fake_pk_loss_xxx prefix → unknown)
  const confirmRes = await request.post("/api/payments/confirm", {
    data: {
      paymentKey: `fake_pk_loss_${idempotencyKey}`,
      orderId: idempotencyKey,
      amount: product.price,
    },
  });
  // unknown 상태 반환 확인
  const confirmBody = (await confirmRes.json()) as { status: string };
  expect(confirmBody.status).toBe("unknown");

  // 확인 중 상태에서 새 payment-attempt 생성 시도 → 409
  const retryRes = await request.post(
    `/api/orders/${orderNumber}/payment-attempt`
  );
  expect(retryRes.status()).toBe(409);

  const retryBody = (await retryRes.json()) as { error: string };
  expect(retryBody.error).toBe("ATTEMPT_IN_PROGRESS");
});

// ---------------------------------------------------------------------------
// 시나리오 4: 웹훅 성공 → 폴링에서 'confirmed' 감지 → 성공 화면 전환
// ---------------------------------------------------------------------------

test("[시나리오 4] 웹훅 성공 → 폴링 감지 → 성공 화면 전환", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  // loss 흐름 → 확인 중 화면으로 이동
  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  await page.getByRole("button", { name: /결제/ }).click();
  await page.waitForURL(/payment\/success/, { timeout: 10_000 });

  // "확인 중" 화면 도달 확인
  const statusRegion = page.getByRole("status");
  await expect(statusRegion).toBeVisible();
  await expect(statusRegion).toContainText(/확인하고 있습니다/);

  // 주문 번호 추출
  const bodyText = await page.locator("body").innerText();
  const orderNumber = extractOrderNumber(bodyText);
  expect(orderNumber).toBeTruthy();
  if (!orderNumber) return;

  // 주문 조회로 idempotencyKey 확인
  const orderRes = await request.get(`/api/orders/${orderNumber}`);
  const orderData = (await orderRes.json()) as {
    status: string;
    paymentAttemptId?: string;
  };
  expect(orderData.status).toBe("unknown");

  // 가짜 웹훅 전송 (payment.done 이벤트)
  const webhookSecret = process.env.TOSS_WEBHOOK_SECRET ?? "test-webhook-secret";
  const webhookBody = JSON.stringify({
    eventType: "PAYMENT_STATUS_CHANGED",
    createdAt: new Date().toISOString(),
    data: {
      paymentKey: `fake_pk_${orderNumber}`,
      orderId: orderNumber,
      status: "DONE",
    },
  });
  const signature = signWebhook(webhookBody, webhookSecret);

  await request.post("/api/payments/webhook", {
    data: JSON.parse(webhookBody),
    headers: { "Toss-Signature": signature },
  });

  // 폴링이 'confirmed'를 감지하면 성공 화면으로 전환
  // useOrderStatus 훅의 refetchInterval: 2s → 최대 30s 대기
  await expect(page.getByText(/결제.*완료|결제가 완료/)).toBeVisible({
    timeout: 35_000,
  });
});

// ---------------------------------------------------------------------------
// 시나리오 5: /orders/[orderNumber] → 서버 Toss 재조회 → 최신 상태 표시
// ---------------------------------------------------------------------------

test("[시나리오 5] 주문 확인 페이지 → 서버 Toss 재조회 → 최신 상태 표시", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  // 직접 API로 주문 생성 (pending → unknown 상태)
  const createRes = await request.post("/api/orders", {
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
  expect(createRes.status()).toBe(201);

  const { orderNumber, idempotencyKey } = (await createRes.json()) as {
    orderNumber: string;
    idempotencyKey: string;
  };

  // loss confirm → unknown 상태
  await request.post("/api/payments/confirm", {
    data: {
      paymentKey: `fake_pk_loss_${idempotencyKey}`,
      orderId: idempotencyKey,
      amount: product.price,
    },
  });

  // /orders/[orderNumber] 접근
  // Server Component이므로 매 방문마다 Toss API 재조회
  // fake PG 환경에서는 getPaymentStatus가 성공 반환 → DB 업데이트 가능
  await page.goto(`/orders/${orderNumber}`);

  // 페이지에 주문 번호 표시
  await expect(page.getByText(orderNumber)).toBeVisible({ timeout: 10_000 });

  // 상태 표시 (success, pending, failed, unknown 중 하나)
  const statusRegion = page.getByRole("status");
  await expect(statusRegion).toBeVisible();
});
