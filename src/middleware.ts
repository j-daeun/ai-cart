import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// Edge Runtime 호환: @supabase/ssr의 createServerClient는 next/headers(Node.js API)를
// 필요로 하므로 Edge에서 사용 불가. createClient를 직접 사용하고 request.cookies로 접근한다.
export const config = {
  matcher: ["/checkout", "/checkout/:path*"],
};

export async function middleware(request: NextRequest) {
  // QUEUE_GUARD_ENABLED=true 일 때만 admission_token 검증 적용.
  // 테스트 환경(.env.test.local)에서 미설정 시 기존 E2E 테스트가 정상 통과한다.
  if (process.env.QUEUE_GUARD_ENABLED !== "true") {
    return NextResponse.next();
  }

  const admissionToken = request.cookies.get("admission_token")?.value;

  const returnTo = encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search);
  const redirectUrl = new URL(`/waiting-room?returnTo=${returnTo}`, request.url);

  if (!admissionToken) {
    return NextResponse.redirect(redirectUrl);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    // 환경 변수 미설정 시 보안 원칙에 따라 접근 차단
    return NextResponse.redirect(redirectUrl);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const now = new Date().toISOString();

  const { data } = await supabase
    .from("queue_tokens")
    .select("id")
    .eq("admission_token", admissionToken)
    .gt("admission_expires_at", now)
    .maybeSingle();

  if (!data) {
    return NextResponse.redirect(redirectUrl);
  }

  return NextResponse.next();
}
