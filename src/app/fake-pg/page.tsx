/**
 * 가짜 결제 대행사 페이지 (E2E 테스트 전용)
 * NEXT_PUBLIC_PAYMENT_PROVIDER=fake 일 때만 활성화.
 * 프로덕션에서는 404를 반환한다.
 */

import { notFound, redirect } from "next/navigation";

interface FakePgSearchParams {
  orderId?: string;
  amount?: string;
  successUrl?: string;
  failUrl?: string;
  scenario?: string;
}

interface FakePgPageProps {
  searchParams: Promise<FakePgSearchParams>;
}

export default async function FakePgPage({ searchParams }: FakePgPageProps) {
  if (process.env.NEXT_PUBLIC_PAYMENT_PROVIDER !== "fake") {
    notFound();
  }

  const params = await searchParams;
  const { orderId, amount, successUrl, failUrl, scenario = "success" } = params;

  if (!orderId || !amount || !successUrl || !failUrl) {
    return (
      <div className="p-4 text-red-600">
        <p>가짜 PG 오류: 필수 파라미터 누락</p>
        <ul className="text-sm mt-2">
          {!orderId && <li>orderId 없음</li>}
          {!amount && <li>amount 없음</li>}
          {!successUrl && <li>successUrl 없음</li>}
          {!failUrl && <li>failUrl 없음</li>}
        </ul>
      </div>
    );
  }

  if (scenario === "failure") {
    // 즉시 실패 리디렉션
    const failRedirect = new URL(failUrl, "http://localhost");
    failRedirect.searchParams.set("orderId", orderId);
    failRedirect.searchParams.set("code", "REJECT");
    failRedirect.searchParams.set("message", "테스트 실패");
    redirect(failRedirect.pathname + failRedirect.search);
  }

  if (scenario === "disconnect") {
    // 아무 동작 없음 — 페이지 freeze 시뮬레이션
    return (
      <div className="p-4 text-center">
        <p>결제 처리 중...</p>
        <p className="text-sm text-gray-500 mt-2">(연결 끊김 시뮬레이션)</p>
      </div>
    );
  }

  if (scenario.startsWith("delay:")) {
    const ms = parseInt(scenario.replace("delay:", ""), 10) || 3000;
    // 클라이언트 측 지연 후 성공 리디렉션 처리
    const successRedirect = buildSuccessUrl(successUrl, orderId, amount);
    return <FakePgDelay successUrl={successRedirect} delayMs={ms} />;
  }

  if (scenario === "loss") {
    // loss 시나리오: successUrl로 리디렉션하지만 paymentKey에 loss_ 접두사 포함
    // → confirm 단계에서 confirmFakePayment가 오류 감지 → unknown 상태
    const lossUrl = new URL(successUrl, "http://localhost");
    lossUrl.searchParams.set("paymentKey", `fake_pk_loss_${orderId}`);
    lossUrl.searchParams.set("orderId", orderId);
    lossUrl.searchParams.set("amount", amount);
    redirect(lossUrl.pathname + lossUrl.search);
  }

  // success: 정상 리디렉션
  const successRedirect = buildSuccessUrl(successUrl, orderId, amount);
  redirect(successRedirect);
}

function buildSuccessUrl(
  successUrl: string,
  orderId: string,
  amount: string
): string {
  const url = new URL(successUrl, "http://localhost");
  url.searchParams.set("paymentKey", `fake_pk_${orderId}`);
  url.searchParams.set("orderId", orderId);
  url.searchParams.set("amount", amount);
  return url.pathname + url.search;
}

/** 클라이언트 측 지연 처리 컴포넌트 */
function FakePgDelay({
  successUrl,
  delayMs,
}: {
  successUrl: string;
  delayMs: number;
}) {
  return (
    <>
      <div className="p-4 text-center">
        <p>결제 처리 중... ({delayMs}ms 지연)</p>
      </div>
      {/* eslint-disable-next-line @next/next/no-sync-scripts */}
      <script
        dangerouslySetInnerHTML={{
          __html: `setTimeout(function(){window.location.href=${JSON.stringify(successUrl)}},${delayMs})`,
        }}
      />
    </>
  );
}
