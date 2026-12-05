/**
 * tests/e2e/s7-undo-redo.spec.ts
 * T032 [US2] — 실행 취소·다시 실행 E2E
 *
 * spec.md US2 Scenarios 1~5 / SC-003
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
      name: "S7 undo/redo E2E 상품",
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

test("편집 완료 후 Ctrl+Z → 직전 상태로 복원 (US2 Scenario 1)", async ({
  page,
}) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  // 사각형 추가
  await page.getByRole("button", { name: "사각형 추가" }).click();
  await expect(
    page.getByRole("button", { name: "실행 취소 (Ctrl+Z)" }),
  ).toBeEnabled();

  // 실행 취소 → 다시 실행 활성화
  await page.keyboard.press("Control+z");
  await expect(
    page.getByRole("button", { name: "다시 실행 (Ctrl+Shift+Z)" }),
  ).toBeEnabled();

  // 취소 후 실행 취소 버튼 비활성 (초기 상태로 돌아감)
  await expect(
    page.getByRole("button", { name: "실행 취소 (Ctrl+Z)" }),
  ).toBeDisabled();
});

test("Ctrl+Shift+Z → 다시 실행 (US2 Scenario 2)", async ({ page }) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  await page.getByRole("button", { name: "텍스트 추가" }).click();
  await page.keyboard.press("Control+z");
  await expect(
    page.getByRole("button", { name: "다시 실행 (Ctrl+Shift+Z)" }),
  ).toBeEnabled();

  await page.keyboard.press("Control+Shift+z");
  await expect(
    page.getByRole("button", { name: "다시 실행 (Ctrl+Shift+Z)" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "실행 취소 (Ctrl+Z)" }),
  ).toBeEnabled();
});

test("취소 후 새 편집 → 다시 실행 목록 초기화 (US2 Scenario 5)", async ({
  page,
}) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  await page.getByRole("button", { name: "텍스트 추가" }).click();
  await page.keyboard.press("Control+z");
  await expect(
    page.getByRole("button", { name: "다시 실행 (Ctrl+Shift+Z)" }),
  ).toBeEnabled();

  // 새 편집 동작
  await page.getByRole("button", { name: "사각형 추가" }).click();

  // 다시 실행 버튼 비활성 (future 초기화)
  await expect(
    page.getByRole("button", { name: "다시 실행 (Ctrl+Shift+Z)" }),
  ).toBeDisabled();
});

test("툴바 취소 버튼으로도 동작 (US2 Scenario 1 - button path)", async ({
  page,
}) => {
  if (!testProductId) test.skip();
  await openEditor(page);

  await page.getByRole("button", { name: "사각형 추가" }).click();
  await page.getByRole("button", { name: "실행 취소 (Ctrl+Z)" }).click();

  await expect(
    page.getByRole("button", { name: "다시 실행 (Ctrl+Shift+Z)" }),
  ).toBeEnabled();
});
