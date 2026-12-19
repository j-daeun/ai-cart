/**
 * 대기 화면 E2E 테스트 (T015/T016/T019)
 *
 * US1: 대기 화면 렌더 + 폴링 + can_proceed 이동
 * US2: 새로고침 시 sessionStorage 토큰 재사용 (FR-003)
 * US3/SC-007: admission-guard 미들웨어 (QUEUE_GUARD_ENABLED=true 환경에서만 의미 있음)
 * US4: 접근성 (axe, 360px, aria-live)
 */

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// ---------------------------------------------------------------------------
// US1 — 대기 화면 렌더 + 폴링
// ---------------------------------------------------------------------------

test("[waiting-room] US1 시나리오 1: 대기 화면 렌더 — 순번·예상 시간 표시", async ({
  page,
}) => {
  // /api/queue POST 모킹 — 토큰 발급
  await page.route("**/api/queue", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ token: "e2e-test-token-001" }),
      });
    } else {
      await route.continue();
    }
  });

  // /api/queue/[token] GET 모킹 — 대기 중 응답
  await page.route("**/api/queue/e2e-test-token-001", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Retry-After": "5" },
      body: JSON.stringify({
        position: 7,
        estimatedWaitSecs: 35,
        canProceed: false,
        nextPollAfterMs: 5000,
      }),
    });
  });

  await page.goto("/waiting-room?returnTo=%2Fcheckout");

  // 순번 표시 확인 (data-testid="queue-position")
  await expect(page.getByTestId("queue-position")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("7번")).toBeVisible();

  // 예상 대기 시간 표시 확인
  await expect(page.getByText(/약.*[분초] 남았습니다/)).toBeVisible();

  // "새로고침해도 순번이 유지됩니다" 안내 확인
  await expect(page.getByText("새로고침해도 순번이 유지됩니다")).toBeVisible();
});

test("[waiting-room] US1 시나리오 2: 폴링 → position 감소 → UI 갱신", async ({
  page,
}) => {
  let callCount = 0;

  await page.route("**/api/queue", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ token: "e2e-token-poll-002" }),
      });
    } else {
      await route.continue();
    }
  });

  await page.route("**/api/queue/e2e-token-poll-002", async (route) => {
    callCount += 1;
    // 1차 → position=5, 2차 → position=3
    const position = callCount === 1 ? 5 : 3;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Retry-After": "1" },
      body: JSON.stringify({
        position,
        estimatedWaitSecs: position * 5,
        canProceed: false,
        nextPollAfterMs: 1000,
      }),
    });
  });

  await page.goto("/waiting-room?returnTo=%2Fcheckout");

  // 1차 응답
  await expect(page.getByText("5번")).toBeVisible({ timeout: 10_000 });

  // 2차 폴링 후 position 감소 확인
  await expect(page.getByText("3번")).toBeVisible({ timeout: 10_000 });
});

test("[waiting-room] US1 시나리오 3: can_proceed → /checkout 이동", async ({
  page,
}) => {
  await page.route("**/api/queue", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ token: "e2e-token-ready-003" }),
      });
    } else {
      await route.continue();
    }
  });

  await page.route("**/api/queue/e2e-token-ready-003", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      // Set-Cookie는 실제 서버에서 담기므로 E2E mock에서는 canProceed만 확인
      body: JSON.stringify({
        position: 0,
        estimatedWaitSecs: 0,
        canProceed: true,
        nextPollAfterMs: 5000,
        admissionToken: "mock-admission-token",
      }),
    });
  });

  // /checkout에서 미들웨어 차단이 없는 환경이므로 그냥 이동 완료를 대기
  await page.goto("/waiting-room?returnTo=%2Fcheckout");

  // can_proceed 시 /checkout으로 이동 (미들웨어 미활성 환경에서 도달 가능)
  await page.waitForURL("**/checkout**", { timeout: 10_000 });
  expect(page.url()).toContain("/checkout");
});

// ---------------------------------------------------------------------------
// US2 — 새로고침 시 sessionStorage 토큰 재사용 (FR-003)
// ---------------------------------------------------------------------------

test("[waiting-room] US2 시나리오 1: 새로고침 후 기존 토큰 재사용", async ({
  page,
}) => {
  let postCount = 0;

  await page.route("**/api/queue", async (route) => {
    if (route.request().method() === "POST") {
      postCount += 1;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ token: "e2e-token-refresh-001" }),
      });
    } else {
      await route.continue();
    }
  });

  await page.route("**/api/queue/e2e-token-refresh-001", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Retry-After": "60" },
      body: JSON.stringify({
        position: 3,
        estimatedWaitSecs: 15,
        canProceed: false,
        nextPollAfterMs: 5000,
      }),
    });
  });

  // 첫 방문 — 토큰 발급
  await page.goto("/waiting-room");
  await expect(page.getByTestId("queue-position")).toBeVisible({ timeout: 10_000 });
  expect(postCount).toBe(1);

  // 새로고침 — 동일 토큰 재사용, POST 없어야 함
  await page.reload();
  await expect(page.getByTestId("queue-position")).toBeVisible({ timeout: 10_000 });
  expect(postCount).toBe(1); // POST 추가 호출 없음
});

// ---------------------------------------------------------------------------
// SC-007 — admission-guard: QUEUE_GUARD_ENABLED=true 환경에서 테스트 의미 있음
// 현재 테스트 환경에서는 미들웨어가 비활성이므로 리다이렉트 검증은 미수행
// ---------------------------------------------------------------------------

test("[waiting-room] SC-007 admission-guard: 미들웨어 활성 환경 메모", async ({
  page,
}) => {
  // QUEUE_GUARD_ENABLED=true 를 .env.test.local에 설정하고 테스트 서버를 재시작하면:
  // - admission_token 쿠키 없이 /checkout 접근 → /waiting-room?returnTo=%2Fcheckout 리다이렉트
  // - admission_expires_at 만료 토큰 → 동일하게 리다이렉트
  //
  // 여기서는 환경 변수 없이도 동작하도록 /waiting-room 렌더 자체만 검증한다.
  await page.goto("/waiting-room");
  await expect(page).toHaveTitle(/대기 중/);
  await expect(page.getByRole("heading", { name: "잠시만 기다려 주세요" })).toBeVisible();
});

// ---------------------------------------------------------------------------
// US4 — 접근성 (axe, 360px, aria-live) T019
// ---------------------------------------------------------------------------

test("[waiting-room] US4 접근성: axe 위반 0건", async ({ page }) => {
  await page.route("**/api/queue", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ token: "e2e-axe-token" }),
      });
    } else {
      await route.continue();
    }
  });

  await page.route("**/api/queue/e2e-axe-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Retry-After": "60" },
      body: JSON.stringify({
        position: 2,
        estimatedWaitSecs: 10,
        canProceed: false,
        nextPollAfterMs: 5000,
      }),
    });
  });

  await page.goto("/waiting-room");
  await expect(page.getByTestId("queue-position")).toBeVisible({ timeout: 10_000 });

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test("[waiting-room] US4 접근성: 360px 뷰포트 가로 스크롤 없음", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });

  await page.route("**/api/queue", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ token: "e2e-360-token" }),
      });
    } else {
      await route.continue();
    }
  });

  await page.route("**/api/queue/e2e-360-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Retry-After": "60" },
      body: JSON.stringify({
        position: 1,
        estimatedWaitSecs: 5,
        canProceed: false,
        nextPollAfterMs: 5000,
      }),
    });
  });

  await page.goto("/waiting-room");
  await expect(page.getByTestId("queue-position")).toBeVisible({ timeout: 10_000 });

  // 가로 스크롤 없음 — scrollWidth가 뷰포트 너비를 초과하지 않아야 함
  const hasHorizontalScroll = await page.evaluate(() => {
    return document.documentElement.scrollWidth > document.documentElement.clientWidth;
  });
  expect(hasHorizontalScroll).toBe(false);
});

test("[waiting-room] US4 접근성: aria-live role=status 존재 확인", async ({
  page,
}) => {
  await page.route("**/api/queue", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ token: "e2e-aria-token" }),
      });
    } else {
      await route.continue();
    }
  });

  await page.route("**/api/queue/e2e-aria-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Retry-After": "60" },
      body: JSON.stringify({
        position: 4,
        estimatedWaitSecs: 20,
        canProceed: false,
        nextPollAfterMs: 5000,
      }),
    });
  });

  await page.goto("/waiting-room");
  await expect(page.getByTestId("queue-position")).toBeVisible({ timeout: 10_000 });

  // QueuePosition: role="status" aria-live="polite" aria-atomic="true"
  const statusRegion = page.getByTestId("queue-position");
  await expect(statusRegion).toHaveAttribute("role", "status");
  await expect(statusRegion).toHaveAttribute("aria-live", "polite");
  await expect(statusRegion).toHaveAttribute("aria-atomic", "true");
});
