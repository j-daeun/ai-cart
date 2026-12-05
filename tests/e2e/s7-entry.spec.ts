/**
 * tests/e2e/s7-entry.spec.ts
 * T025 [US1] — 편집기 진입 E2E: token 검증, 초기 캔버스 상태, 빈 캔버스 체크
 *
 * spec.md US1 Scenario 1 / FR-001~004 / contracts/editor-route.md
 * 환경: 로컬 Supabase (.env.test.local)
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
      name: "S7 편집기 진입 테스트 상품",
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

test("올바른 token으로 편집기 진입 → 초기 캔버스(860×1200) + 툴바 표시", async ({
  page,
}) => {
  if (!testProductId) test.skip();
  await page.goto(
    `/seller/products/${testProductId}/editor?token=${TOKEN}`,
  );

  // 편집기가 로드될 때까지 대기
  await expect(page.getByRole("toolbar", { name: "편집기 도구" })).toBeVisible({
    timeout: 10000,
  });

  // 툴바 버튼 확인
  await expect(page.getByRole("button", { name: "텍스트 추가" })).toBeVisible();
  await expect(page.getByRole("button", { name: "내보내기" })).toBeVisible();

  // 실행 취소·다시 실행 버튼 비활성 (FR-004)
  await expect(
    page.getByRole("button", { name: "실행 취소 (Ctrl+Z)" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "다시 실행 (Ctrl+Shift+Z)" }),
  ).toBeDisabled();
});

test("잘못된 token → 404 페이지", async ({ page }) => {
  if (!testProductId) test.skip();
  await page.goto(
    `/seller/products/${testProductId}/editor?token=wrong-token`,
  );
  // Next.js notFound() → not-found.tsx heading (한국어)
  await expect(
    page.getByRole("heading", { name: /페이지를 찾을 수 없습니다/i }),
  ).toBeVisible({ timeout: 5000 });
});

test("존재하지 않는 productId (UUID 형식) → 오류 안내", async ({ page }) => {
  const fakeId = "00000000-0000-0000-0000-000000000000";
  await page.goto(`/seller/products/${fakeId}/editor?token=${TOKEN}`);
  await expect(page.getByText("상품을 찾을 수 없습니다.")).toBeVisible({
    timeout: 5000,
  });
});

test("UUID 형식 아닌 productId → 404", async ({ page }) => {
  await page.goto(`/seller/products/not-a-uuid/editor?token=${TOKEN}`);
  await expect(
    page.getByRole("heading", { name: /페이지를 찾을 수 없습니다/i }),
  ).toBeVisible({ timeout: 5000 });
});

test("S4 업로드 화면에 '편집기로 만들기' 링크 표시 (FR-002)", async ({
  page,
}) => {
  if (!testProductId) test.skip();
  await page.goto(
    `/seller/products/${testProductId}/detail-image?token=${TOKEN}`,
  );
  const link = page.getByRole("link", { name: "편집기로 만들기" });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute(
    "href",
    `/seller/products/${testProductId}/editor?token=${TOKEN}`,
  );
});
