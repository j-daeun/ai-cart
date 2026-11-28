/**
 * 결제 실패·재시도 E2E 테스트 (T040)
 * Phase 6 — US3 실패 흐름 + 재시도
 */

import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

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

async function setupCart(page: Page, product: SeedProduct) {
  const item = {
    id: `${product.id}-{}`,
    productId: product.id,
    productName: product.name,
    productPrice: product.price,
    selectedOptions: {},
    quantity: 1,
    thumbnailUrl: null,
  };
  await page.evaluate((cartItem) => {
    sessionStorage.setItem(
      "ai-cart-storage",
      JSON.stringify({ state: { items: [cartItem] }, version: 0 })
    );
  }, item);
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

// ---------------------------------------------------------------------------
// 시나리오 1: failure → 실패 화면 + 재시도 버튼
// ---------------------------------------------------------------------------

test("[US3] 결제 실패: failure 시나리오 → 실패 화면 + 다시 결제하기", async ({
  page,
  request,
}) => {
  const product = await getAvailableProduct(request);

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  await page.getByRole("button", { name: /결제/ }).click();

  // fake-pg failure → /payment/fail
  await page.waitForURL(/payment\/fail/, { timeout: 15_000 });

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

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  await page.getByRole("button", { name: /결제/ }).click();
  await page.waitForURL(/payment\/fail/, { timeout: 15_000 });

  const bodyText = await page.locator("body").innerText();
  const orderNumber = extractOrderNumber(bodyText);
  expect(orderNumber).toBeTruthy();
  if (!orderNumber) return;

  // 다시 결제하기 → success 흐름
  await page.getByRole("button", { name: "다시 결제하기" }).click();
  await page.waitForURL(/payment\/success|fake-pg/, { timeout: 10_000 });

  if (page.url().includes("fake-pg")) {
    await page.waitForURL(/payment\/success/, { timeout: 10_000 });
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

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");
  await fillCheckout(page);

  await page.getByRole("button", { name: /결제/ }).click();
  await page.waitForURL(/payment\/fail/, { timeout: 15_000 });

  await page.getByRole("link", { name: "장바구니로 돌아가기" }).click();
  await expect(page).toHaveURL("/cart");
});
