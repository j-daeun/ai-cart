/**
 * 접근성 E2E 테스트 (T045)
 *
 * @axe-core/playwright로 주요 화면 axe 검사 — 위반 0건 assertion.
 * 환경: NEXT_PUBLIC_PAYMENT_PROVIDER=fake (.env.test.local)
 */

import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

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

async function setupCartStorage(page: Page, product: SeedProduct) {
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

// ---------------------------------------------------------------------------
// 테스트
// ---------------------------------------------------------------------------

test("[접근성] /cart — axe 위반 0건", async ({ page, request }) => {
  const product = await getAvailableProduct(request);

  // sessionStorage 세팅을 위해 먼저 도메인 접근
  await page.goto("/cart");
  await setupCartStorage(page, product);
  await page.reload();

  // 장바구니 항목 렌더 대기
  await expect(page.getByText(product.name)).toBeVisible({ timeout: 10_000 });

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test("[접근성] /checkout — axe 위반 0건", async ({ page, request }) => {
  const product = await getAvailableProduct(request);

  // sessionStorage 세팅을 위해 먼저 도메인 접근
  await page.goto("/checkout?source=cart");
  await setupCartStorage(page, product);
  await page.reload();

  // 주문 항목 렌더 대기
  await expect(page.getByText(product.name)).toBeVisible({ timeout: 10_000 });

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test("[접근성] /payment/success — axe 위반 0건", async ({ page, request }) => {
  const product = await getAvailableProduct(request);

  // 주문 생성 (API 직접 호출)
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
    idempotencyKey: string;
    amount: number;
  };

  // 성공 URL 직접 방문 → 서버에서 confirmPaymentAndUpdate 호출 → PaymentSuccess 렌더
  await page.goto(
    `/payment/success?paymentKey=fake_pk_${idempotencyKey}&orderId=${idempotencyKey}&amount=${amount}`
  );
  await expect(page.getByText("결제가 완료되었습니다")).toBeVisible({
    timeout: 15_000,
  });

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
