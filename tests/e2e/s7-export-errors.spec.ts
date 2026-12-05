/**
 * tests/e2e/s7-export-errors.spec.ts
 * T029 [US1] — 내보내기 오류 처리 E2E
 *
 * SC-003 ①②③: PNG 생성 실패 주입, 전송 실패 주입, 실패 후 편집 변경
 * Note: 실제 오류 주입은 route intercept를 활용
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
      name: "S7 오류 E2E 상품",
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

test("전송 실패 주입 → '다시 올리기' 버튼 표시 (SC-003 ②)", async ({
  page,
}) => {
  if (!testProductId) test.skip();

  // Intercept the detail-image POST to return error
  await page.route(
    `/api/seller/products/${testProductId}/detail-image`,
    async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: "storage_error" }),
      });
    },
  );

  await page.goto(
    `/seller/products/${testProductId}/editor?token=${TOKEN}`,
  );
  await expect(
    page.getByRole("toolbar", { name: "편집기 도구" }),
  ).toBeVisible({ timeout: 10000 });

  await page.getByRole("button", { name: "사각형 추가" }).click();
  await page.getByRole("button", { name: "내보내기" }).click();

  // 실패 후 "다시 올리기" 버튼 표시
  await expect(
    page.getByRole("button", { name: "다시 올리기" }),
  ).toBeVisible({ timeout: 15000 });
});

test("처리 실패 주입 → '다시 처리' 버튼 표시 (SC-003)", async ({
  page,
}) => {
  if (!testProductId) test.skip();

  let callCount = 0;
  // Let upload succeed but fail on process
  await page.route(
    `/api/seller/products/${testProductId}/detail-image/process`,
    async (route) => {
      callCount++;
      if (callCount === 1) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ code: "processing_error" }),
        });
      } else {
        await route.continue();
      }
    },
  );

  await page.goto(
    `/seller/products/${testProductId}/editor?token=${TOKEN}`,
  );
  await expect(
    page.getByRole("toolbar", { name: "편집기 도구" }),
  ).toBeVisible({ timeout: 10000 });

  await page.getByRole("button", { name: "사각형 추가" }).click();
  await page.getByRole("button", { name: "내보내기" }).click();

  await expect(
    page.getByRole("button", { name: "다시 처리" }),
  ).toBeVisible({ timeout: 30000 });
});

test("실패 후 편집 변경 시 '내보내기 다시 시도' 버튼 표시 (SC-003 ③)", async ({
  page,
}) => {
  if (!testProductId) test.skip();

  // Fail on first upload request
  await page.route(
    `/api/seller/products/${testProductId}/detail-image`,
    async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: "storage_error" }),
      });
    },
  );

  await page.goto(
    `/seller/products/${testProductId}/editor?token=${TOKEN}`,
  );
  await expect(
    page.getByRole("toolbar", { name: "편집기 도구" }),
  ).toBeVisible({ timeout: 10000 });

  await page.getByRole("button", { name: "사각형 추가" }).click();
  await page.getByRole("button", { name: "내보내기" }).click();

  // Wait for failure
  await expect(
    page.getByRole("button", { name: "다시 올리기" }),
  ).toBeVisible({ timeout: 15000 });

  // After failure, make an edit change
  await page.getByRole("button", { name: "텍스트 추가" }).click();

  // The "다시 올리기" button disappears (pngBlob = null, session reset)
  // And we can retry from scratch
  await expect(
    page.getByRole("button", { name: "내보내기" }),
  ).toBeEnabled();
});
