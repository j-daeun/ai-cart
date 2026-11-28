/**
 * create_payment_attempt 멱등 키 보장 단위 테스트 (TDD — Phase 3)
 *
 * createPaymentAttempt: src/lib/payments/attempt.ts (Phase 6 T026-T028에서 생성)
 * 현재 모듈 미존재 → import 실패 → 모든 테스트 실패 (Constitution I 예외: 먼저 작성)
 *
 * Phase 6 구현 후 이 파일 전체가 통과해야 한다.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

// Supabase 서버 클라이언트 mock (hoisted: import보다 먼저 실행)
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(),
}));

// Phase 6에서 생성되는 서비스 함수 (현재 미존재 → 이 import가 실패하여 모든 테스트 실패)
// createPaymentAttempt: orderId + amount → {idempotencyKey, amount} | {error: 'ATTEMPT_IN_PROGRESS'}
import { createPaymentAttempt } from "@/lib/payments/attempt";
import { createServerSupabaseClient } from "@/lib/supabase/server";

// --- Helpers ---

type RpcResult =
  | {
      data: {
        result: "created";
        attempt_id: string;
        idempotency_key: string;
        amount: number;
      };
      error: null;
    }
  | { data: { result: "ATTEMPT_IN_PROGRESS" }; error: null }
  | { data: null; error: { message: string } };

function buildMockSupabase(rpcResult: RpcResult) {
  return { rpc: vi.fn().mockResolvedValue(rpcResult) };
}

// ---

describe("create_payment_attempt 멱등 키 보장", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("케이스 1: 활성 시도 없을 때 → 새 attempt 생성 성공", async () => {
    const mock = buildMockSupabase({
      data: {
        result: "created",
        attempt_id: "uuid-case1",
        idempotency_key: "ik-case1",
        amount: 10000,
      },
      error: null,
    });
    vi.mocked(createServerSupabaseClient).mockResolvedValue(
      mock as unknown as SupabaseClient
    );

    const result = await createPaymentAttempt("order-1", 10000);

    expect(result).toMatchObject({ idempotencyKey: "ik-case1", amount: 10000 });
    expect(mock.rpc).toHaveBeenCalledWith("create_payment_attempt", {
      p_order_id: "order-1",
      p_amount: 10000,
    });
  });

  it("케이스 2: pending 시도 존재 시 → ATTEMPT_IN_PROGRESS 반환", async () => {
    const mock = buildMockSupabase({
      data: { result: "ATTEMPT_IN_PROGRESS" },
      error: null,
    });
    vi.mocked(createServerSupabaseClient).mockResolvedValue(
      mock as unknown as SupabaseClient
    );

    const result = await createPaymentAttempt("order-2", 10000);

    expect(result).toMatchObject({ error: "ATTEMPT_IN_PROGRESS" });
  });

  it("케이스 3: unknown 시도 존재 시 → ATTEMPT_IN_PROGRESS (확인 중 보호)", async () => {
    // unknown = 결제 결과 불명 → 새 시도 금지 (같은 주문이 두 번 결제되면 안 됨)
    const mock = buildMockSupabase({
      data: { result: "ATTEMPT_IN_PROGRESS" },
      error: null,
    });
    vi.mocked(createServerSupabaseClient).mockResolvedValue(
      mock as unknown as SupabaseClient
    );

    const result = await createPaymentAttempt("order-3", 10000);

    expect(result).toMatchObject({ error: "ATTEMPT_IN_PROGRESS" });
  });

  it("케이스 4: confirmed 시도 존재 시 → ATTEMPT_IN_PROGRESS (이미 결제 완료)", async () => {
    const mock = buildMockSupabase({
      data: { result: "ATTEMPT_IN_PROGRESS" },
      error: null,
    });
    vi.mocked(createServerSupabaseClient).mockResolvedValue(
      mock as unknown as SupabaseClient
    );

    const result = await createPaymentAttempt("order-4", 10000);

    expect(result).toMatchObject({ error: "ATTEMPT_IN_PROGRESS" });
  });

  it("케이스 5: 모두 failed 상태일 때 → 새 attempt 생성 성공 (재시도 허용)", async () => {
    const mock = buildMockSupabase({
      data: {
        result: "created",
        attempt_id: "uuid-case5",
        idempotency_key: "ik-case5",
        amount: 10000,
      },
      error: null,
    });
    vi.mocked(createServerSupabaseClient).mockResolvedValue(
      mock as unknown as SupabaseClient
    );

    const result = await createPaymentAttempt("order-5", 10000);

    expect(result).toMatchObject({ idempotencyKey: "ik-case5", amount: 10000 });
  });

  it("케이스 6: 동시 삽입 2개 → 1개만 성공, 나머지 ATTEMPT_IN_PROGRESS", async () => {
    // DB SELECT FOR UPDATE 잠금 → 먼저 실행된 것만 성공
    // 두 번째 호출이 ATTEMPT_IN_PROGRESS를 반환하도록 순차 mock 설정
    const mock = {
      rpc: vi
        .fn()
        .mockResolvedValueOnce({
          data: {
            result: "created",
            attempt_id: "uuid-case6",
            idempotency_key: "ik-case6",
            amount: 10000,
          },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { result: "ATTEMPT_IN_PROGRESS" },
          error: null,
        }),
    };
    vi.mocked(createServerSupabaseClient).mockResolvedValue(
      mock as unknown as SupabaseClient
    );

    const [result1, result2] = await Promise.all([
      createPaymentAttempt("order-6", 10000),
      createPaymentAttempt("order-6", 10000),
    ]);

    const successes = [result1, result2].filter((r) => "idempotencyKey" in r);
    const failures = [result1, result2].filter((r) => "error" in r);

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ error: "ATTEMPT_IN_PROGRESS" });
  });
});
