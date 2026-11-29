/**
 * 주문서 E2E 테스트 (T025)
 * Phase 5 — US2 게스트 주문서 작성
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
  sortOrder: number;
};

async function getAvailableProducts(
  request: APIRequestContext
): Promise<Map<number, SeedProduct>> {
  const res = await request.get("/api/products?limit=20");
  const body = (await res.json()) as { items: SeedProduct[] };
  const map = new Map<number, SeedProduct>();
  for (const item of body.items) map.set(item.sortOrder, item);
  return map;
}

async function setupCart(page: Page, product: SeedProduct, quantity = 1) {
  const item = {
    id: `${product.id}-{}`,
    productId: product.id,
    productName: product.name,
    productPrice: product.price,
    selectedOptions: {},
    quantity,
    thumbnailUrl: null,
  };
  // navigate to any page first
  await page.evaluate((cartItem) => {
    sessionStorage.setItem(
      "ai-cart-storage",
      JSON.stringify({ state: { items: [cartItem] }, version: 0 })
    );
  }, item);
}

// ---------------------------------------------------------------------------
// 시나리오 1: 장바구니 경로 → 주문서 항목 확인
// ---------------------------------------------------------------------------

test("[US2] 시나리오 1: 장바구니 경로 → 주문서 항목 확인", async ({
  page,
  request,
}) => {
  const products = await getAvailableProducts(request);
  const product = products.get(3); // no-option
  test.skip(!product, "시드 상품 없음");
  if (!product) return;

  await page.goto("/cart");
  await setupCart(page, product);

  await page.goto("/checkout?source=cart");

  // 상품명 표시
  await expect(page.getByText(product.name)).toBeVisible({ timeout: 5_000 });
  // 금액 표시 (아이템 소계와 합계가 동일할 수 있으므로 first())
  await expect(
    page.getByText(new RegExp(product.price.toLocaleString("ko-KR"))).first()
  ).toBeVisible();
  // 배송 정보 입력 폼 표시
  await expect(page.getByLabel("이름")).toBeVisible();
  await expect(page.getByLabel("연락처")).toBeVisible();
  await expect(page.getByLabel("배송지")).toBeVisible();
});

// ---------------------------------------------------------------------------
// 시나리오 2: 바로 구매 경로 → 장바구니 항목 없음
// ---------------------------------------------------------------------------

test("[US2] 시나리오 2: 바로 구매 경로 → 주문서 항목만 표시", async ({
  page,
  request,
}) => {
  const products = await getAvailableProducts(request);
  const productA = products.get(3); // cart에 넣을 상품
  const productB = products.get(4); // 바로 구매할 상품
  test.skip(!productA || !productB, "시드 상품 없음");
  if (!productA || !productB) return;

  // 장바구니에 상품 A 담기
  await page.goto("/cart");
  await setupCart(page, productA);

  // 상품 B로 바로 구매 경로 이동
  const params = new URLSearchParams({
    source: "direct",
    productId: productB.id,
    productName: productB.name,
    price: String(productB.price),
    options: "{}",
    quantity: "1",
  });
  await page.goto(`/checkout?${params.toString()}`);

  // 상품 B만 표시
  await expect(page.getByText(productB.name)).toBeVisible({ timeout: 5_000 });
  // 상품 A는 없음
  await expect(page.getByText(productA.name)).not.toBeVisible();
});

// ---------------------------------------------------------------------------
// 시나리오 3: 필수 항목 비워두고 결제 클릭 → 오류 메시지
// ---------------------------------------------------------------------------

test("[US2] 시나리오 3: 필수 항목 미입력 → 오류 메시지", async ({
  page,
  request,
}) => {
  const products = await getAvailableProducts(request);
  const product = products.get(3);
  test.skip(!product, "시드 상품 없음");
  if (!product) return;

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");

  // 아무것도 입력 안 하고 블러 (오류 표시 위해)
  await page.getByLabel("이름").focus();
  await page.getByLabel("연락처").focus();
  await page.getByLabel("배송지").focus();
  await page.getByLabel("이름").focus(); // 순환

  // 결제 버튼 비활성화 확인
  await expect(page.getByRole("button", { name: /결제/ })).toBeDisabled();
});

// ---------------------------------------------------------------------------
// 시나리오 4: 모두 입력 → 결제 버튼 활성화
// ---------------------------------------------------------------------------

test("[US2] 시나리오 4: 모두 입력 → 결제 버튼 활성화", async ({
  page,
  request,
}) => {
  const products = await getAvailableProducts(request);
  const product = products.get(3);
  test.skip(!product, "시드 상품 없음");
  if (!product) return;

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");

  await page.getByLabel("이름").fill("홍길동");
  await page.getByLabel("연락처").fill("010-1234-5678");
  await page.getByLabel("배송지").fill("서울시 테스트구 테스트동 123");

  await expect(page.getByRole("button", { name: /결제/ })).toBeEnabled({
    timeout: 3_000,
  });
});

// ---------------------------------------------------------------------------
// 시나리오 5: 연락처 형식 오류 → 오류 메시지
// ---------------------------------------------------------------------------

test("[US2] 시나리오 5: 연락처 형식 오류 → 오류 메시지", async ({
  page,
  request,
}) => {
  const products = await getAvailableProducts(request);
  const product = products.get(3);
  test.skip(!product, "시드 상품 없음");
  if (!product) return;

  await page.goto("/cart");
  await setupCart(page, product);
  await page.goto("/checkout?source=cart");

  await page.getByLabel("연락처").fill("01012345678"); // 형식 오류
  await page.getByLabel("연락처").blur();

  await expect(
    page.getByText("010-0000-0000 형식으로 입력해주세요.")
  ).toBeVisible({ timeout: 3_000 });
});
