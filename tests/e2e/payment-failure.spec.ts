/**
 * 결제 실패·재시도 E2E 테스트 (T040)
 * Phase 6 — US3 실패 흐름 + 재시도
 *
 * NEXT_PUBLIC_FAKE_PG_SCENARIO 환경 변수 미설정 시 기본값이 "success"이므로
 * CheckoutPage UI를 우회하고 API 직접 호출 + page.goto로 failure 시나리오를 테스트한다.
 */

import { test, expect, type APIRequestContext } from "@playwright/test";

// 사용하는 모든 라우트 사전 컴파일 (Windows dev 초기 로딩 대응)
test.beforeAll(async ({ request }) => {
  await Promise.allSettled([
    request.get("/fake-pg"),
    request.get("/payment/fail?orderId=warmup"),
    request.get("/payment/success?paymentKey=x&orderId=warmup&amount=100"),
    request.get("/api/orders/warmup/payment-attempt"), // 재시도 API 라우트 컴파일
    request.get("/cart"),                              // 장바구니로 돌아가기 대상
  ]);
});

type SeedProduct = {
  id: string;
  price: number;
  name: string;
  isSoldOut: boolean;
};

async function getAvailableProduct(request: APIRequestContext): Promise<SeedProduct> {
  const res = await request.get("/api/products?limit=20");
  const body = (await res.json()) as { items: SeedProduct[] };
  const product = body.items.find((p) => !p.isSoldOut);
  if (!product) throw new Error("재고 있는 시드 상품 없음");
  return product;
}

async function createOrder(request: APIRequestContext, product: SeedProduct) {
  const res = await request.post("/api/orders", {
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
  expect(res.status()).toBe(201);
  return (await res.json()) as {
    orderNumber: string;
    idempotencyKey: string;
    amount: number;
  };
}

// ---------------------------------------------------------------------------
// 시나리오 1: failure → 실패 화면 + 재시도 버튼
// ---------------------------------------------------------------------------

test("[US3] 결제 실패: failure 시나리오 → 실패 화면 + 다시 결제하기", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);
  const { idempotencyKey, amount } = await createOrder(request, product);

  const origin = "http://localhost:3000";
  const params = new URLSearchParams({
    orderId: idempotencyKey,
    amount: String(amount),
    successUrl: `${origin}/payment/success?paymentKey=fake_pk_${idempotencyKey}&orderId=${idempotencyKey}&amount=${amount}`,
    failUrl: `${origin}/payment/fail?orderId=${idempotencyKey}&code=REJECT&message=테스트+실패`,
    scenario: "failure",
  });

  await page.goto(`/fake-pg?${params.toString()}`);
  // CI 로컬 Supabase 이미지 504 타임아웃이 'load' 이벤트를 차단하므로 domcontentloaded 사용
  await page.waitForURL(/payment\/fail/, { timeout: 30_000, waitUntil: "domcontentloaded" });

  // 실패 화면
  await expect(page.getByText(/결제에 실패했습니다/)).toBeVisible({ timeout: 5_000 });

  // 다시 결제하기 버튼
  await expect(
    page.getByRole("button", { name: "다시 결제하기" })
  ).toBeVisible();

  // 장바구니로 돌아가기 링크
  await expect(
    page.getByRole("link", { name: "장바구니로 돌아가기" })
  ).toBeVisible();
});

// ---------------------------------------------------------------------------
// 시나리오 2: 실패 → 재시도 → success → 최종 1건 확인
// ---------------------------------------------------------------------------

test("[US3] 재시도: 실패 후 재시도 → success → 최종 confirmed 1건", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);
  const { orderNumber, idempotencyKey, amount } = await createOrder(request, product);

  const origin = "http://localhost:3000";
  const params = new URLSearchParams({
    orderId: idempotencyKey,
    amount: String(amount),
    successUrl: `${origin}/payment/success?paymentKey=fake_pk_${idempotencyKey}&orderId=${idempotencyKey}&amount=${amount}`,
    failUrl: `${origin}/payment/fail?orderId=${idempotencyKey}&code=REJECT&message=테스트+실패`,
    scenario: "failure",
  });

  await page.goto(`/fake-pg?${params.toString()}`);
  await page.waitForURL(/payment\/fail/, { timeout: 30_000, waitUntil: "domcontentloaded" });

  await expect(page.getByText(/결제에 실패했습니다/)).toBeVisible({ timeout: 5_000 });

  // 다시 결제하기 → success 흐름 (NEXT_PUBLIC_FAKE_PG_SCENARIO ?? "success")
  await page.getByRole("button", { name: "다시 결제하기" }).click();
  await page.waitForURL(/payment\/success|fake-pg/, { timeout: 60_000 });

  if (page.url().includes("fake-pg")) {
    await page.waitForURL(/payment\/success/, { timeout: 60_000 });
  }

  await expect(page.getByText(/결제가 완료되었습니다/)).toBeVisible({ timeout: 10_000 });

  // 최종 주문 상태 확인
  const orderRes = await request.get(`/api/orders/${orderNumber}`);
  expect(orderRes.status()).toBe(200);
  const orderData = (await orderRes.json()) as { status: string };
  expect(orderData.status).toBe("success");
});

// ---------------------------------------------------------------------------
// 시나리오 3: 장바구니로 돌아가기 링크
// ---------------------------------------------------------------------------

test("[US3] 장바구니로 돌아가기 링크 → /cart", async ({ page, request }) => {
  const product = await getAvailableProduct(request);
  const { idempotencyKey, amount } = await createOrder(request, product);

  const origin = "http://localhost:3000";
  const params = new URLSearchParams({
    orderId: idempotencyKey,
    amount: String(amount),
    successUrl: `${origin}/payment/success?paymentKey=fake_pk_${idempotencyKey}&orderId=${idempotencyKey}&amount=${amount}`,
    failUrl: `${origin}/payment/fail?orderId=${idempotencyKey}&code=REJECT&message=테스트+실패`,
    scenario: "failure",
  });

  await page.goto(`/fake-pg?${params.toString()}`);
  await page.waitForURL(/payment\/fail/, { timeout: 30_000, waitUntil: "domcontentloaded" });

  await page.getByRole("link", { name: "장바구니로 돌아가기" }).click();
  await page.waitForURL("/cart", { timeout: 30_000, waitUntil: "domcontentloaded" });
});
