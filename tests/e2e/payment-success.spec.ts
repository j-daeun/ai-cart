/**
 * 결제 성공 E2E 테스트 (T039)
 * Phase 6 — US3 장바구니 → 주문서 → 성공 흐름
 */

import { test, expect, type Page, type APIRequestContext } from "@playwright/test";


type SeedProduct = {
  id: string;
  price: number;
  name: string;
  isSoldOut: boolean;
  sortOrder: number;
};

async function getAvailableProduct(request: APIRequestContext): Promise<SeedProduct> {
  const res = await request.get("/api/products?limit=20");
  const body = (await res.json()) as { items: SeedProduct[] };
  const product = body.items.find((p) => !p.isSoldOut);
  if (!product) throw new Error("재고 있는 시드 상품 없음 — npm run seed:local 먼저 실행");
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
  return item.id;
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
// 결제 성공 흐름: 장바구니 → 주문서 → fake-pg success → 성공 화면
// ---------------------------------------------------------------------------

test("[US3] 결제 성공: 장바구니 → 성공 화면 → 주문 항목 장바구니 제거", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const product = await getAvailableProduct(request);

  await page.goto("/cart");
  const cartItemId = await setupCart(page, product);
  // waitUntil: 'domcontentloaded' — CI 로컬 Supabase 이미지 504 타임아웃이 'load' 이벤트를 차단하므로
  await page.goto("/checkout?source=cart", { waitUntil: "domcontentloaded" });

  await fillCheckout(page);

  const payBtn = page.getByRole("button", { name: /결제/ });
  // CI 환경에서 React 하이드레이션 완료까지 여유 확보
  await expect(payBtn).toBeEnabled({ timeout: 10_000 });
  await payBtn.click();

  // fake-pg success → /payment/success
  // waitUntil: 'domcontentloaded' — 성공 화면의 상품 썸네일 504 타임아웃이 'load' 이벤트를 차단하므로
  await page.waitForURL(/payment\/success/, { timeout: 90_000, waitUntil: "domcontentloaded" });

  // 성공 화면: "결제가 완료되었습니다" + 주문 번호
  await expect(page.getByText(/결제가 완료되었습니다/)).toBeVisible({ timeout: 10_000 });

  const bodyText = await page.locator("body").innerText();
  const orderNumber = extractOrderNumber(bodyText);
  expect(orderNumber).toBeTruthy();
  expect(orderNumber).toMatch(/ORD-\d{8}-[A-Z0-9]{4}/);

  // 주문 확인 링크
  await expect(
    page.getByRole("link", { name: "주문 확인하기" })
  ).toBeVisible();

  // payment/success의 useEffect(clearAll)가 sessionStorage에 반영될 때까지 대기.
  // useEffect는 브라우저 페인트 이후 실행되므로 텍스트 visible 확인만으로는 충분하지 않음.
  // page.goto 전에 미리 대기하지 않으면 페이지 전환 시 useEffect가 취소될 수 있음.
  await page.waitForFunction(
    () => {
      const raw = sessionStorage.getItem("ai-cart-storage");
      if (!raw) return true;
      try {
        const parsed = JSON.parse(raw);
        return (parsed?.state?.items?.length ?? 0) === 0;
      } catch {
        return false;
      }
    },
    { timeout: 10_000 }
  );

  // 장바구니: 주문 항목 제거 확인
  await page.goto("/cart");
  await expect(page.getByText(product.name)).not.toBeVisible({ timeout: 3_000 });
  await expect(page.getByText("장바구니가 비어있습니다")).toBeVisible();
});
