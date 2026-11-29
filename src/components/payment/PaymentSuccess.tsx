"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useCartStore } from "@/lib/cart/store";
import type { OrderSource } from "@/types/order";

interface PaymentSuccessProps {
  orderNumber: string;
  items: Array<{
    productName: string;
    selectedOptions: Record<string, string>;
    quantity: number;
    subtotal: number;
  }>;
  totalAmount: number;
  source?: OrderSource;
  // 장바구니 경로일 때 제거할 아이템 ID 목록
  cartItemIds?: string[];
}

export default function PaymentSuccess({
  orderNumber,
  items,
  totalAmount,
  source,
  cartItemIds,
}: PaymentSuccessProps) {
  const removeItems = useCartStore((s) => s.removeItems);
  const clearAll = useCartStore((s) => s.clearAll);

  useEffect(() => {
    // 장바구니 경로: 결제 완료 후 카트 항목 제거
    // cartItemIds가 있으면 특정 항목만, 없으면 전체 클리어 (서버 success 페이지 경유 시)
    if (source === "cart") {
      useCartStore.persist.rehydrate();
      if (cartItemIds?.length) {
        removeItems(cartItemIds);
      } else {
        clearAll();
      }
    }
  }, [source, cartItemIds, removeItems, clearAll]);

  return (
    <div className="p-4 max-w-full overflow-x-hidden">
      <h1 className="text-xl font-bold mb-2">결제가 완료되었습니다</h1>
      <p className="text-gray-600 mb-6">주문 번호: {orderNumber}</p>

      {/* 주문 항목 요약 */}
      <section className="mb-6">
        <h2 className="font-semibold mb-2">주문 내역</h2>
        <ul className="divide-y border rounded">
          {items.map((item, idx) => {
            const opts = Object.entries(item.selectedOptions)
              .map(([k, v]) => `${k}: ${v}`)
              .join(", ");
            return (
              <li key={idx} className="p-3 text-sm">
                <p className="font-medium">{item.productName}</p>
                {opts && <p className="text-gray-500">{opts}</p>}
                <div className="flex justify-between mt-1">
                  <span>수량 {item.quantity}</span>
                  <span>{item.subtotal.toLocaleString("ko-KR")}원</span>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex justify-between font-semibold mt-3 py-2 border-t">
          <span>총 금액</span>
          <span>{totalAmount.toLocaleString("ko-KR")}원</span>
        </div>
      </section>

      <Link
        href={`/orders/${orderNumber}`}
        className="block w-full text-center border border-blue-600 text-blue-600 py-3 rounded mb-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
      >
        주문 확인하기
      </Link>
      <Link
        href="/"
        className="block w-full text-center text-gray-500 py-3 text-sm rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        쇼핑 계속하기
      </Link>
    </div>
  );
}
