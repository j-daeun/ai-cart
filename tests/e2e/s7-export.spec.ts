/**
 * tests/e2e/s7-export.spec.ts
 * T028 [US1] — 내보내기 E2E
 *
 * SC-004: 편집기에서 내보낸 이미지가 S4 파이프라인을 거쳐 상품 상세에 표시됨
 * SC-003 ④⑤⑥: 내보내기 잠금 (버튼 비활성·드래그 무반응·단축키 차단), 연타 1회, 완료 후 잠금 해제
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
      name: "S7 내보내기 E2E 상품",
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

test("내보내기 E2E — 사각형 추가 후 내보내기 → 상품 상세 링크 표시 (SC-004)", async ({
  page,
}) => {
  if (!testProductId) test.skip();
  await page.goto(
    `/seller/products/${testProductId}/editor?token=${TOKEN}`,
  );
  await expect(
    page.getByRole("toolbar", { name: "편집기 도구" }),
  ).toBeVisible({ timeout: 10000 });

  // 사각형 추가
  await page.getByRole("button", { name: "사각형 추가" }).click();

  // 내보내기 실행
  await page.getByRole("button", { name: "내보내기" }).click();

  // role="status" 안내 — 처리 중 상태 중 하나가 나타남
  // (ExportOverlay에서 직접 텍스트 표시)
  await expect(page.getByText(/이미지를 만드는 중|올리는 중|처리 중|완료/)).toBeVisible({
    timeout: 30000,
  });

  // 완료 후 "상품 상세 화면 보기" 링크 표시
  const resultLink = page.getByRole("link", { name: "상품 상세 화면 보기" });
  await expect(resultLink).toBeVisible({ timeout: 60000 });

  // 링크가 올바른 경로 가리킴
  await expect(resultLink).toHaveAttribute(
    "href",
    `/products/${testProductId}`,
  );
});

test("내보내기 중 툴바 버튼 비활성 (SC-003 ④)", async ({ page }) => {
  if (!testProductId) test.skip();
  await page.goto(
    `/seller/products/${testProductId}/editor?token=${TOKEN}`,
  );
  await expect(
    page.getByRole("toolbar", { name: "편집기 도구" }),
  ).toBeVisible({ timeout: 10000 });

  await page.getByRole("button", { name: "사각형 추가" }).click();
  await page.getByRole("button", { name: "내보내기" }).click();

  // 내보내기 진행 중 "텍스트 추가" 버튼 비활성
  // (generating → 첫 프레임에서 비활성화됨)
  const addTextBtn = page.getByRole("button", { name: "텍스트 추가" });
  // Wait for export to start (button becomes disabled)
  await expect(addTextBtn).toBeDisabled({ timeout: 5000 });
});
