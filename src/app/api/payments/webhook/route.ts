import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createHmac } from "crypto";

export async function POST(request: NextRequest) {
  // Toss-Signature HMAC-SHA256 검증
  const signature = request.headers.get("Toss-Signature");
  if (!signature) {
    return NextResponse.json(
      { error: "SIGNATURE_MISSING" },
      { status: 400 }
    );
  }

  const rawBody = await request.text();
  const webhookSecret = process.env.TOSS_WEBHOOK_SECRET ?? "";

  // fake PG 테스트 환경에서는 secret이 'test-webhook-secret'일 수 있음
  const expectedSig = createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("base64");

  if (signature !== expectedSig) {
    return NextResponse.json(
      { error: "INVALID_SIGNATURE" },
      { status: 400 }
    );
  }

  let payload: { data?: { orderId?: string; status?: string } };
  try {
    payload = JSON.parse(rawBody) as typeof payload;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const orderId = payload?.data?.orderId; // = idempotency_key
  const tossStatus = payload?.data?.status;

  if (!orderId) {
    return NextResponse.json({ error: "MISSING_ORDER_ID" }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();

  // idempotency_key로 payment_attempts 조회
  const { data: attempt, error } = await supabase
    .from("payment_attempts")
    .select("id, status")
    .eq("idempotency_key", orderId)
    .single();

  if (error || !attempt) {
    // 존재하지 않는 시도 — 무시하고 200 반환 (Toss 재전송 방지)
    return NextResponse.json({});
  }

  // 멱등 처리: 이미 확정 상태 → 재처리 없이 200
  if (attempt.status === "confirmed" || attempt.status === "failed") {
    return NextResponse.json({});
  }

  // unknown → confirmed 또는 failed로 업데이트
  const newStatus =
    tossStatus === "DONE" ? "confirmed" : "failed";

  await supabase
    .from("payment_attempts")
    .update({ status: newStatus })
    .eq("id", attempt.id);

  return NextResponse.json({});
}
