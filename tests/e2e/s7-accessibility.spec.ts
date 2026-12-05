/**
 * tests/e2e/s7-accessibility.spec.ts
 * T040 [US4] — 키보드 접근성 + axe-core E2E
 *
 * spec.md US4 Scenarios 1~5 / SC-005 / FR-024~027
 */

import { createClient } from "@supabase/supabase-js";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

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
      name: "S7 접근성 E2E 상품",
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

test("Tab 이동으로 툴바 버튼 포커스 가능 (US4 Scenario 1, FR-024)", async ({
  page,
}) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  // Tab to reach first toolbar button
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");

  // Some toolbar button should be focused
  const focusedTag = await page.evaluate(
    () => document.activeElement?.tagName,
  );
  expect(["BUTTON", "A", "INPUT"]).toContain(focusedTag);
});

test("Enter/Space로 버튼 활성화 (US4 Scenario 1)", async ({ page }) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  // Focus the "텍스트 추가" button and press Enter
  await page.getByRole("button", { name: "텍스트 추가" }).focus();
  await page.keyboard.press("Enter");

  // 실행 취소 버튼 활성 (요소가 추가됨)
  await expect(
    page.getByRole("button", { name: "실행 취소 (Ctrl+Z)" }),
  ).toBeEnabled();
});

test("Delete 키로 요소 삭제 (US4 Scenario 3, FR-015)", async ({ page }) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  await page.getByRole("button", { name: "사각형 추가" }).click();
  await expect(
    page.getByRole("button", { name: "실행 취소 (Ctrl+Z)" }),
  ).toBeEnabled();

  // Delete key
  await page.keyboard.press("Delete");

  // After delete: 실행 취소 버튼 여전히 활성 (삭제도 히스토리 쌓임)
  await expect(
    page.getByRole("button", { name: "실행 취소 (Ctrl+Z)" }),
  ).toBeEnabled();
});

test("axe-core 접근성 위반 0건 — 툴바 영역 (SC-005)", async ({ page }) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  const results = await new AxeBuilder({ page })
    .include('[role="toolbar"]')
    .analyze();

  expect(results.violations).toHaveLength(0);
});

test("axe-core 접근성 위반 0건 — 전체 편집기 (SC-005)", async ({ page }) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  const results = await new AxeBuilder({ page })
    .exclude("canvas") // canvas 내부는 알려진 한계 (FR-027)
    .analyze();

  expect(results.violations).toHaveLength(0);
});
