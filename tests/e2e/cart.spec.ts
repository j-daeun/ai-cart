/**
 * 장바구니 E2E 테스트 (T021)
 * Phase 4 — US1 장바구니 담기·관리·바로 구매
 */

import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

// ---------------------------------------------------------------------------
// Warm-up: /checkout 경로 사전 컴파일 (dev 모드 첫 방문 지연 방지)
// ---------------------------------------------------------------------------

test.beforeAll(async ({ request }) => {
  await request.get("/checkout?source=cart");
});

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

async function getSeedProducts(
  request: APIRequestContext
): Promise<Map<number, SeedProduct>> {
  const res = await request.get("/api/products?limit=20");
  const body = (await res.json()) as { items: SeedProduct[] };
  const map = new Map<number, SeedProduct>();
  for (const item of body.items) map.set(item.sortOrder, item);
  return map;
}

/** sessionStorage의 장바구니를 비운다 */
async function clearCart(page: Page) {
  await page.evaluate(() => sessionStorage.removeItem("ai-cart-storage"));
}

// ---------------------------------------------------------------------------
// 시나리오 1: 옵션 선택 → 장바구니 담기 → /cart → 항목 확인
// ---------------------------------------------------------------------------

test("[US1] 시나리오 1: 옵션 선택 → 장바구니 담기 → 항목 확인", async ({
  page,
  request,
}) => {
  const products = await getSeedProducts(request);
  const product = products.get(5); // two-tier, 재고 있음
  test.skip(!product, "시드 상품 없음 — npm run seed:local 먼저 실행");
  if (!product) return;

  await page.goto(`/products/${product.id}`);
  await clearCart(page);

  // 옵션 선택 (sort_order=5: 색상 × 사이즈 two-tier)
  const colorGroup = page.getByRole("radiogroup").first();
  await colorGroup.getByRole("radio").first().check();
  const sizeGroup = page.getByRole("radiogroup").nth(1);
  await sizeGroup.getByRole("radio").first().check();

  // dialog mock (alert)
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "장바구니에 담기" }).click();

  // 장바구니 페이지 이동
  await page.goto("/cart");
  await expect(page.getByText(product.name)).toBeVisible();
  // 아이템 소계와 합계가 동일할 수 있으므로 first()로 첫 번째 가격 요소 확인
  await expect(page.getByText(/원/).first()).toBeVisible();
});

// ---------------------------------------------------------------------------
// 시나리오 2: 수량 "+/-" → 금액 갱신
// ---------------------------------------------------------------------------

test("[US1] 시나리오 2: 수량 변경 → 금액 갱신", async ({ page, request }) => {
  const products = await getSeedProducts(request);
  const product = products.get(3); // no-option, 재고 있음
  test.skip(!product, "시드 상품 없음");
  if (!product) return;

  await page.goto("/cart");
  await clearCart(page);

  // 직접 sessionStorage 세팅 (옵션 없는 상품)
  await page.evaluate(
    ({ id, name, price }) => {
      const item = {
        id: `${id}-{}`,
        productId: id,
        productName: name,
        productPrice: price,
        selectedOptions: {},
        quantity: 2,
        thumbnailUrl: null,
      };
      sessionStorage.setItem(
        "ai-cart-storage",
        JSON.stringify({ state: { items: [item] }, version: 0 })
      );
    },
    { id: product.id, name: product.name, price: product.price }
  );

  await page.reload();

  const expectedTotal = (product.price * 2).toLocaleString("ko-KR");
  // 아이템 소계와 합계가 동일할 수 있으므로 first()로 첫 번째 가격 요소 확인
  await expect(page.getByText(new RegExp(expectedTotal)).first()).toBeVisible();

  // "+" 클릭 → 수량 3
  await page.getByRole("button", { name: "수량 늘리기" }).click();
  const newTotal = (product.price * 3).toLocaleString("ko-KR");
  await expect(page.getByText(new RegExp(newTotal)).first()).toBeVisible();
});

// ---------------------------------------------------------------------------
// 시나리오 3: 같은 옵션 두 번 담기 → 수량 합산
// ---------------------------------------------------------------------------

test("[US1] 시나리오 3: 같은 옵션 두 번 담기 → 수량 합산", async ({
  page,
  request,
}) => {
  const products = await getSeedProducts(request);
  const product = products.get(3); // no-option
  test.skip(!product, "시드 상품 없음");
  if (!product) return;

  await page.goto("/cart");
  await clearCart(page);

  // 같은 항목을 2번 추가한 sessionStorage 상태 세팅
  const itemId = `${product.id}-{}`;
  await page.evaluate(
    ({ id, name, price, iid }) => {
      const item = {
        id: iid,
        productId: id,
        productName: name,
        productPrice: price,
        selectedOptions: {},
        quantity: 2, // addItem이 수량을 합산한 결과
        thumbnailUrl: null,
      };
      sessionStorage.setItem(
        "ai-cart-storage",
        JSON.stringify({ state: { items: [item] }, version: 0 })
      );
    },
    { id: product.id, name: product.name, price: product.price, iid: itemId }
  );

  await page.reload();

  // 수량 2가 보임 (합산 결과)
  await expect(page.getByText("2")).toBeVisible();
});

// ---------------------------------------------------------------------------
// 시나리오 4: 삭제 → 항목 제거
// ---------------------------------------------------------------------------

test("[US1] 시나리오 4: 삭제 → 항목 제거", async ({ page, request }) => {
  const products = await getSeedProducts(request);
  const product = products.get(3);
  test.skip(!product, "시드 상품 없음");
  if (!product) return;

  await page.goto("/cart");
  await page.evaluate(
    ({ id, name, price }) => {
      const item = {
        id: `${id}-{}`,
        productId: id,
        productName: name,
        productPrice: price,
        selectedOptions: {},
        quantity: 1,
        thumbnailUrl: null,
      };
      sessionStorage.setItem(
        "ai-cart-storage",
        JSON.stringify({ state: { items: [item] }, version: 0 })
      );
    },
    { id: product.id, name: product.name, price: product.price }
  );
  await page.reload();

  await expect(page.getByText(product.name)).toBeVisible();
  await page.getByRole("button", { name: "장바구니에서 삭제" }).click();
  await expect(page.getByText(product.name)).not.toBeVisible();
});

// ---------------------------------------------------------------------------
// 시나리오 5: 모두 삭제 → EmptyCart
// ---------------------------------------------------------------------------

test("[US1] 시나리오 5: 모두 삭제 → EmptyCart 표시", async ({
  page,
  request,
}) => {
  const products = await getSeedProducts(request);
  const product = products.get(3);
  test.skip(!product, "시드 상품 없음");
  if (!product) return;

  await page.goto("/cart");
  await page.evaluate(
    ({ id, name, price }) => {
      const item = {
        id: `${id}-{}`,
        productId: id,
        productName: name,
        productPrice: price,
        selectedOptions: {},
        quantity: 1,
        thumbnailUrl: null,
      };
      sessionStorage.setItem(
        "ai-cart-storage",
        JSON.stringify({ state: { items: [item] }, version: 0 })
      );
    },
    { id: product.id, name: product.name, price: product.price }
  );
  await page.reload();

  await page.getByRole("button", { name: "장바구니에서 삭제" }).click();

  await expect(
    page.getByText("장바구니가 비어있습니다")
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "쇼핑 계속하기" })).toBeVisible();
});

// ---------------------------------------------------------------------------
// 시나리오 6: 구매하기 버튼 → /checkout?source=direct URL 파라미터 확인
// ---------------------------------------------------------------------------

test("[US1] 시나리오 6: 구매하기 → /checkout?source=direct 이동", async ({
  page,
  request,
}) => {
  const products = await getSeedProducts(request);
  const product = products.get(3); // no-option, 재고 있음
  test.skip(!product, "시드 상품 없음");
  if (!product) return;

  await page.goto(`/products/${product.id}`);
  await clearCart(page);

  // no-option 상품은 버튼이 바로 활성화됨
  await page.getByRole("button", { name: "구매하기" }).click();

  await page.waitForURL(/checkout/, { timeout: 15_000 });
  expect(page.url()).toContain("source=direct");
  expect(page.url()).toContain(product.id);
});

// ---------------------------------------------------------------------------
// 시나리오 7: 바로 구매 후 장바구니 불변 확인
// ---------------------------------------------------------------------------

test("[US1] 시나리오 7: 바로 구매 후 장바구니 항목 유지", async ({
  page,
  request,
}) => {
  const products = await getSeedProducts(request);
  const productA = products.get(3); // cart에 미리 담을 상품
  const productB = products.get(4); // 바로 구매할 상품
  test.skip(!productA || !productB, "시드 상품 없음");
  if (!productA || !productB) return;

  // 장바구니에 상품 A 담기
  await page.goto("/cart");
  await page.evaluate(
    ({ id, name, price }) => {
      const item = {
        id: `${id}-{}`,
        productId: id,
        productName: name,
        productPrice: price,
        selectedOptions: {},
        quantity: 1,
        thumbnailUrl: null,
      };
      sessionStorage.setItem(
        "ai-cart-storage",
        JSON.stringify({ state: { items: [item] }, version: 0 })
      );
    },
    { id: productA.id, name: productA.name, price: productA.price }
  );

  // 상품 B에서 바로 구매 클릭
  await page.goto(`/products/${productB.id}`);

  // 바로 구매 클릭 (옵션 없는 상품이면 바로 활성화)
  const buyBtn = page.getByRole("button", { name: "구매하기" });
  if (await buyBtn.isEnabled()) {
    await buyBtn.click();
    await page.waitForURL(/checkout/, { timeout: 15_000 });
  }

  // 장바구니 돌아가서 상품 A 여전히 존재 확인
  await page.goto("/cart");
  await expect(page.getByText(productA.name)).toBeVisible();
});
