import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const NOW = new Date("2026-11-29T10:00:00Z").getTime();

// 시간 고정
vi.stubGlobal("Date", class extends Date {
  static now() { return NOW; }
  constructor(value?: string | number | Date) {
    super(value ?? NOW);
  }
});

// Supabase 클라이언트 모킹 — vi.hoisted()로 먼저 초기화
const { mockMaybeSingle, mockSelect, mockUpdate, mockEq } = vi.hoisted(() => ({
  mockMaybeSingle: vi.fn(),
  mockSelect: vi.fn(),
  mockUpdate: vi.fn(),
  mockEq: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn().mockResolvedValue({
    from: vi.fn().mockReturnValue({
      select: mockSelect,
      update: mockUpdate,
    }),
  }),
}));

vi.stubGlobal("crypto", { randomUUID: () => "admission-uuid-1234" });

import { GET } from "./route";

function makeRequest(token: string) {
  return new NextRequest(`http://localhost:3000/api/queue/${token}`, {
    method: "GET",
  });
}

function makeParams(token: string) {
  return { params: Promise.resolve({ token }) };
}

describe("GET /api/queue/[token]", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // update chain: .update().eq() → success
    mockEq.mockResolvedValue({ error: null });
    mockUpdate.mockReturnValue({ eq: mockEq });
  });

  it("토큰 없음 → 404", async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle });
    mockSelect.mockReturnValue({ eq: mockEq });

    const response = await GET(makeRequest("bad-token"), makeParams("bad-token"));
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("TOKEN_NOT_FOUND");
  });

  it("만료된 토큰 → 404", async () => {
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "1",
        token: "expired-token",
        position: 5,
        estimated_wait_secs: 25,
        can_proceed: false,
        admission_token: null,
        last_polled_at: null,
        cached_response: null,
        created_at: new Date(NOW - 2 * 60 * 60 * 1000).toISOString(), // 2시간 전
        expires_at: new Date(NOW - 1000).toISOString(), // 1초 전 만료
      },
      error: null,
    });
    mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle });
    mockSelect.mockReturnValue({ eq: mockEq });

    const response = await GET(makeRequest("expired-token"), makeParams("expired-token"));
    expect(response.status).toBe(404);
  });

  it("5초 이내 재조회 시 cached_response 반환", async () => {
    const cached = {
      position: 3,
      estimatedWaitSecs: 15,
      canProceed: false,
      nextPollAfterMs: 5000,
    };
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "2",
        token: "valid-token",
        position: 3,
        estimated_wait_secs: 15,
        can_proceed: false,
        admission_token: null,
        last_polled_at: new Date(NOW - 2000).toISOString(), // 2초 전 조회
        cached_response: cached,
        created_at: new Date(NOW - 15000).toISOString(),
        expires_at: new Date(NOW + 3600000).toISOString(),
      },
      error: null,
    });
    mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle });
    mockSelect.mockReturnValue({ eq: mockEq });

    const response = await GET(makeRequest("valid-token"), makeParams("valid-token"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as typeof cached;
    expect(body).toEqual(cached);
    // Retry-After 헤더 존재
    expect(response.headers.get("Retry-After")).toBeTruthy();
  });

  it("정상 대기 중 응답 → 200 + position/canProceed=false", async () => {
    // update chain override
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    mockUpdate.mockReturnValue({ eq: mockUpdateEq });

    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "3",
        token: "waiting-token",
        position: 10, // 10초 경과 → 10 - 2 = 8
        estimated_wait_secs: 50,
        can_proceed: false,
        admission_token: null,
        last_polled_at: null,
        cached_response: null,
        created_at: new Date(NOW - 10000).toISOString(), // 10초 전 발급
        expires_at: new Date(NOW + 3590000).toISOString(),
      },
      error: null,
    });
    mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle });
    mockSelect.mockReturnValue({ eq: mockEq });

    const response = await GET(makeRequest("waiting-token"), makeParams("waiting-token"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { canProceed: boolean; position: number };
    expect(body.canProceed).toBe(false);
    expect(body.position).toBeGreaterThanOrEqual(0);
  });

  it("position=0 → can_proceed=true + Set-Cookie admission_token", async () => {
    const mockUpdateEq2 = vi.fn().mockResolvedValue({ error: null });
    mockUpdate.mockReturnValue({ eq: mockUpdateEq2 });

    mockMaybeSingle.mockResolvedValue({
      data: {
        id: "4",
        token: "ready-token",
        position: 1, // 1 - floor(5000/5000) = 0 → can_proceed
        estimated_wait_secs: 5,
        can_proceed: false,
        admission_token: null,
        last_polled_at: null,
        cached_response: null,
        created_at: new Date(NOW - 5000).toISOString(), // 5초 전 발급
        expires_at: new Date(NOW + 3595000).toISOString(),
      },
      error: null,
    });
    mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle });
    mockSelect.mockReturnValue({ eq: mockEq });

    const response = await GET(makeRequest("ready-token"), makeParams("ready-token"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { canProceed: boolean; admissionToken: string };
    expect(body.canProceed).toBe(true);
    expect(body.admissionToken).toBe("admission-uuid-1234");

    const setCookie = response.headers.get("Set-Cookie");
    expect(setCookie).toContain("admission_token=admission-uuid-1234");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Path=/checkout");
    expect(setCookie).toContain("Max-Age=300");
  });
});
