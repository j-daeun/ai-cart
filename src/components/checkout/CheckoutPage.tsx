"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { CheckoutItemInput, ShippingInfo, CreateOrderResponse } from "@/types/order";
import type { OrderSource } from "@/types/order";
import { useCartStore } from "@/lib/cart/store";
import ShippingForm from "./ShippingForm";
import OrderSummary from "./OrderSummary";

interface CheckoutPageProps {
  source: OrderSource;
  // source=direct 일 때 searchParams에서 파싱된 값
  directItems?: CheckoutItemInput[];
}

export default function CheckoutPage({ source, directItems }: CheckoutPageProps) {
  const router = useRouter();
  const cartItems = useCartStore((s) => s.items);
  const removeItems = useCartStore((s) => s.removeItems);

  const [mounted, setMounted] = useState(false);
  const [shipping, setShipping] = useState<ShippingInfo>({
    name: "",
    phone: "",
    address: "",
  });
  const [isShippingValid, setIsShippingValid] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (source === "cart") {
      useCartStore.persist.rehydrate();
    }
    setMounted(true);
  }, [source]);

  // 주문 항목 결정
  const items: CheckoutItemInput[] =
    source === "direct"
      ? (directItems ?? [])
      : mounted
      ? cartItems.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          productPrice: item.productPrice,
          selectedOptions: item.selectedOptions,
          quantity: item.quantity,
        }))
      : [];

  const totalAmount = items.reduce(
    (sum, item) => sum + item.productPrice * item.quantity,
    0
  );

  const canSubmit = isShippingValid && items.length > 0 && !isSubmitting;

  async function handlePayment() {
    if (!canSubmit) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items,
          shipping,
          source,
          totalAmount,
        }),
      });

      if (!res.ok) {
        const err = (await res.json()) as { error: string; message?: string };
        setSubmitError(err.message ?? "주문 생성에 실패했습니다.");
        return;
      }

      const { orderNumber, idempotencyKey, amount } =
        (await res.json()) as CreateOrderResponse;

      const isFake = process.env.NEXT_PUBLIC_PAYMENT_PROVIDER === "fake";

      if (isFake) {
        const scenario = process.env.NEXT_PUBLIC_FAKE_PG_SCENARIO ?? "success";
        const successUrl = `${window.location.origin}/payment/success`;
        const failUrl = `${window.location.origin}/payment/fail`;
        const params = new URLSearchParams({
          orderId: idempotencyKey,
          amount: String(amount),
          successUrl: `${successUrl}?paymentKey=fake_pk_${idempotencyKey}&orderId=${idempotencyKey}&amount=${amount}`,
          failUrl: `${failUrl}?orderId=${idempotencyKey}&code=REJECT&message=테스트+실패`,
          scenario,
        });
        router.push(`/fake-pg?${params.toString()}`);
      } else {
        // Toss Payments SDK (Phase 6 T031에서 완성)
        // 임시: Toss SDK loadTossPayments 호출
        const { loadTossPayments } = await import("@tosspayments/tosspayments-sdk");
        const toss = await loadTossPayments(
          process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY ?? ""
        );
        const payment = toss.payment({ customerKey: "GUEST_" + idempotencyKey });
        await payment.requestPayment({
          method: "CARD",
          amount: { currency: "KRW", value: amount },
          orderId: idempotencyKey,
          orderName: items[0]?.productName ?? "주문",
          successUrl: `${window.location.origin}/payment/success`,
          failUrl: `${window.location.origin}/payment/fail`,
        });
      }

      // 장바구니 경로: 주문 항목 ID 목록 (결제 성공 후 PaymentSuccess에서 removeItems 처리)
      // 여기서는 아무것도 하지 않음 (결제 결과 페이지에서 처리)
    } catch {
      setSubmitError("결제 처리 중 오류가 발생했습니다. 다시 시도해 주세요.");
    } finally {
      // 에러가 나면 버튼 재활성화 (성공 시 페이지 이동되므로 도달 안 함)
      setIsSubmitting(false);
    }
  }

  if (!mounted && source === "cart") {
    return (
      <div className="p-4">
        <h1 className="text-xl font-bold mb-4">주문서</h1>
      </div>
    );
  }

  return (
    <div className="p-4 max-w-full overflow-x-hidden">
      <h1 className="text-xl font-bold mb-6">주문서</h1>

      {items.length === 0 && (
        <p className="text-red-500 mb-4">주문 항목이 없습니다. 장바구니로 돌아가 주세요.</p>
      )}

      <OrderSummary items={items} />

      <ShippingForm
        onChange={(data, valid) => {
          setShipping(data);
          setIsShippingValid(valid);
        }}
      />

      {submitError && (
        <p role="alert" className="text-red-500 mb-4">
          {submitError}
        </p>
      )}

      <button
        type="button"
        disabled={!canSubmit}
        aria-disabled={!canSubmit}
        onClick={handlePayment}
        className={[
          "w-full py-4 rounded font-semibold text-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1",
          canSubmit
            ? "bg-blue-600 text-white"
            : "bg-gray-200 text-gray-400 cursor-not-allowed",
        ].join(" ")}
      >
        {isSubmitting ? "처리 중..." : "결제하기"}
      </button>
    </div>
  );
}
