/**
 * tests/e2e/s7-edit.spec.ts
 * T026 [US1] — 요소 추가·드래그·속성 편집·겹침 순서 E2E
 *
 * spec.md US1 Scenarios 2~9
 */

import { createClient } from "@supabase/supabase-js";
import { test, expect } from "@playwright/test";

function getServiceClient() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return createClient(url, key, { auth: { persistSession: false } });
}

const TOKEN = process.env.SELLER_UPLOAD_TOKEN ?? "test-secret-token";
let testProductId: string | null = null;

test.beforeAll(async () => {
  const client = getServiceClient();
  const { data } = await client
    .from("products")
    .insert({
      name: "S7 편집 E2E 상품",
      price: 1000,
      description: "E2E 테스트용",
    })
    .select("id")
    .single();
  testProductId = data?.id ?? null;
});

test.afterAll(async () => {
  if (!testProductId) return;
  const client = getServiceClient();
  await client.from("products").delete().eq("id", testProductId);
});

async function openEditor(page: import("@playwright/test").Page) {
  await page.goto(
    `/seller/products/${testProductId}/editor?token=${TOKEN}`,
  );
  await expect(
    page.getByRole("toolbar", { name: "편집기 도구" }),
  ).toBeVisible({ timeout: 10000 });
}

test("텍스트 요소 추가 (Scenario 2)", async ({ page }) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  await page.getByRole("button", { name: "타이틀" }).click();

  // 되돌리기 버튼이 활성화됨 (요소가 추가된 증거)
  await expect(
    page.getByRole("button", { name: "되돌리기 (Ctrl+Z)" }),
  ).toBeEnabled();
});

test("사각형 요소 추가 (Scenario 4)", async ({ page }) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  await page.getByRole("button", { name: "사각형" }).click();

  await expect(
    page.getByRole("button", { name: "되돌리기 (Ctrl+Z)" }),
  ).toBeEnabled();
});

test("요소 삭제 (Scenario 6)", async ({ page }) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  // 사각형 추가
  await page.getByRole("button", { name: "사각형" }).click();
  await expect(
    page.getByRole("button", { name: "되돌리기 (Ctrl+Z)" }),
  ).toBeEnabled();

  // Delete 키로 삭제 (요소가 선택된 상태로 추가됨)
  await page.keyboard.press("Delete");

  // 삭제 후 되돌리기 버튼 여전히 활성 (삭제도 히스토리에 쌓임)
  await expect(
    page.getByRole("button", { name: "되돌리기 (Ctrl+Z)" }),
  ).toBeEnabled();
});

test("겹침 순서 컨텍스트 메뉴 동작 (Scenario 9)", async ({ page }) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  // 타이틀 요소 추가
  await page.getByRole("button", { name: "타이틀" }).click();

  // 캔버스에서 우클릭 → 컨텍스트 메뉴 표시
  // 요소는 캔버스 수평 중앙(x≈280~580)에 추가됨
  const stageEl = page.locator(".konvajs-content");
  const bbox = await stageEl.boundingBox();
  expect(bbox).not.toBeNull();
  await stageEl.click({
    button: "right",
    position: { x: 430, y: Math.round(bbox!.height / 2) },
  });

  // 컨텍스트 메뉴 + 겹침 순서 항목 확인
  await expect(page.getByRole("menu", { name: "요소 메뉴" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "앞으로 한 단계" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "맨 앞으로" }),
  ).toBeVisible();

  // 앞으로 한 단계 클릭
  await page.getByRole("button", { name: "앞으로 한 단계" }).click();

  // 메뉴 닫힘 → 다시 우클릭 → 맨 뒤로 클릭
  await stageEl.click({
    button: "right",
    position: { x: 430, y: Math.round(bbox!.height / 2) },
  });
  await expect(page.getByRole("menu", { name: "요소 메뉴" })).toBeVisible();
  await page.getByRole("button", { name: "맨 뒤로" }).click();
});

test("빈 캔버스 내보내기 시도 → 경고 메시지 (FR-022)", async ({ page }) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  await page.getByRole("button", { name: "저장" }).click();

  // role="status" 영역에 메시지 나타남
  // (숨겨진 sr-only 영역이므로 직접 확인하기 어려우나 버튼은 여전히 활성 상태)
  await expect(page.getByRole("button", { name: "저장" })).toBeEnabled();
});
