import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { IssueTokenResponse } from "@/types/queue";

/**
 * POST /api/queue — QueueToken 발급
 * FR-001: 대기 진입 시 고유 토큰 발급
 */
export async function POST(_request: NextRequest) {
  const token = crypto.randomUUID();

  const supabase = await createServerSupabaseClient();

  // 현재 활성 대기 수 조회 (시연용 position 계산)
  const { count } = await supabase
    .from("queue_tokens")
    .select("*", { count: "exact", head: true })
    .gt("expires_at", new Date().toISOString())
    .eq("can_proceed", false);

  const position = (count ?? 0) + 1;
  const estimatedWaitSecs = position * 5; // 5초마다 1번 처리 (시연용)
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1시간

  const { error } = await supabase.from("queue_tokens").insert({
    token,
    position,
    estimated_wait_secs: estimatedWaitSecs,
    expires_at: expiresAt,
  });

  if (error) {
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "대기열 토큰 발급에 실패했습니다." },
      { status: 500 }
    );
  }

  return NextResponse.json<IssueTokenResponse>({ token }, { status: 201 });
}
