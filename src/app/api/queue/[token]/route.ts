import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { QueuePollResponse } from "@/types/queue";

const DEDUP_WINDOW_MS = 5000; // 5초
const NEXT_POLL_AFTER_MS = 5000;
const ADMISSION_TTL_MS = 300 * 1000; // 300초

/**
 * GET /api/queue/[token] — QueuePosition 조회
 * FR-002: 순번·예상시간·canProceed·nextPollAfterMs 반환
 * FR-008: 5초 이내 재조회 시 cached_response 반환
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;

  const supabase = await createServerSupabaseClient();

  // 토큰 조회
  const { data: row, error: fetchError } = await supabase
    .from("queue_tokens")
    .select(
      "id, token, position, estimated_wait_secs, can_proceed, admission_token, last_polled_at, cached_response, created_at, expires_at"
    )
    .eq("token", token)
    .maybeSingle();

  if (fetchError || !row) {
    return NextResponse.json(
      {
        error: "TOKEN_NOT_FOUND",
        message: "대기 토큰을 찾을 수 없습니다. 다시 시도해 주세요.",
      },
      { status: 404 }
    );
  }

  // 만료 체크
  if (new Date(row.expires_at as string) <= new Date()) {
    return NextResponse.json(
      {
        error: "TOKEN_NOT_FOUND",
        message: "대기 토큰을 찾을 수 없습니다. 다시 시도해 주세요.",
      },
      { status: 404 }
    );
  }

  // Deduplication window 체크 (5초 이내 재조회)
  if (row.last_polled_at && row.cached_response) {
    const lastPolled = new Date(row.last_polled_at as string).getTime();
    const elapsed = Date.now() - lastPolled;
    if (elapsed < DEDUP_WINDOW_MS) {
      const remainingMs = DEDUP_WINDOW_MS - elapsed;
      return NextResponse.json(row.cached_response as QueuePollResponse, {
        status: 200,
        headers: {
          "Retry-After": String(Math.ceil(remainingMs / 1000)),
        },
      });
    }
  }

  // Position 감소 로직 (시연용: 5초마다 1씩 감소)
  const createdAt = new Date(row.created_at as string).getTime();
  const elapsed = Date.now() - createdAt;
  const initialPosition = row.position as number;
  const newPosition = Math.max(
    0,
    initialPosition - Math.floor(elapsed / 5000)
  );

  let responseBody: QueuePollResponse;
  const headers: Record<string, string> = {
    "Retry-After": String(NEXT_POLL_AFTER_MS / 1000),
  };

  if (newPosition === 0) {
    // 입장 가능 — admission_token 발급
    const admissionToken = row.admission_token ?? crypto.randomUUID();
    const admissionExpiresAt = new Date(
      Date.now() + ADMISSION_TTL_MS
    ).toISOString();

    // DB 갱신
    await supabase
      .from("queue_tokens")
      .update({
        position: 0,
        estimated_wait_secs: 0,
        can_proceed: true,
        admission_token: admissionToken,
        admission_expires_at: admissionExpiresAt,
        last_polled_at: new Date().toISOString(),
        cached_response: {
          position: 0,
          estimatedWaitSecs: 0,
          canProceed: true,
          nextPollAfterMs: 0,
          admissionToken,
        },
      })
      .eq("id", row.id);

    responseBody = {
      position: 0,
      estimatedWaitSecs: 0,
      canProceed: true,
      nextPollAfterMs: 0,
      admissionToken,
    };

    // Set-Cookie: admission_token HttpOnly SameSite=Strict Path=/checkout Max-Age=300
    headers[
      "Set-Cookie"
    ] = `admission_token=${admissionToken}; HttpOnly; SameSite=Strict; Path=/checkout; Max-Age=300`;
    headers["Retry-After"] = "0";
  } else {
    const estimatedWaitSecs = newPosition * 5;
    responseBody = {
      position: newPosition,
      estimatedWaitSecs,
      canProceed: false,
      nextPollAfterMs: NEXT_POLL_AFTER_MS,
    };

    // DB 갱신 (position + dedup cache)
    await supabase
      .from("queue_tokens")
      .update({
        position: newPosition,
        estimated_wait_secs: estimatedWaitSecs,
        last_polled_at: new Date().toISOString(),
        cached_response: responseBody,
      })
      .eq("id", row.id);
  }

  return NextResponse.json(responseBody, { status: 200, headers });
}
