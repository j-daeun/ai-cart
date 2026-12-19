import { describe, it, expect, vi, beforeEach } from "vitest";

// Supabase 클라이언트 모킹 — vi.hoisted()로 먼저 초기화
const { mockInsert, mockSelect, mockGt, mockEq } = vi.hoisted(() => ({
  mockInsert: vi.fn(),
  mockSelect: vi.fn(),
  mockGt: vi.fn(),
  mockEq: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn().mockResolvedValue({
    from: vi.fn().mockReturnValue({
      select: mockSelect,
      insert: mockInsert,
    }),
  }),
}));

// crypto.randomUUID 모킹
const TEST_UUID = "550e8400-e29b-41d4-a716-446655440000";
vi.stubGlobal("crypto", { randomUUID: () => TEST_UUID });

import { POST } from "./route";
import { NextRequest } from "next/server";

function makeRequest() {
  return new NextRequest("http://localhost:3000/api/queue", { method: "POST" });
}

describe("POST /api/queue", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // 기본 체인 모킹: .select().gt().eq() → count=0
    mockEq.mockResolvedValue({ count: 0, error: null });
    mockGt.mockReturnValue({ eq: mockEq });
    mockSelect.mockReturnValue({ gt: mockGt });
    // insert 성공
    mockInsert.mockResolvedValue({ error: null });
  });

  it("성공 시 201 + token UUID 반환", async () => {
    const response = await POST(makeRequest());
    expect(response.status).toBe(201);
    const body = (await response.json()) as { token: string };
    expect(body.token).toBe(TEST_UUID);
  });

  it("DB 오류 시 500 반환", async () => {
    mockInsert.mockResolvedValue({ error: { message: "DB error" } });
    const response = await POST(makeRequest());
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("INTERNAL_ERROR");
  });
});
