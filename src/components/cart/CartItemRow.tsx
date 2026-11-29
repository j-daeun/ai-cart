"use client";

import type { CartItem } from "@/types/cart";
import { useCartStore } from "@/lib/cart/store";

interface CartItemRowProps {
  item: CartItem;
}

export default function CartItemRow({ item }: CartItemRowProps) {
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);

  const optionLabels = Object.entries(item.selectedOptions)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");

  return (
    <li className="flex items-start gap-3 py-4 border-b last:border-b-0">
      {/* 상품 정보 */}
      <div className="flex-1 min-w-0">
        <p className="font-semibold truncate">{item.productName}</p>
        {optionLabels && (
          <p className="text-sm text-gray-500 truncate">{optionLabels}</p>
        )}
        <p className="text-sm font-medium mt-1">
          {(item.productPrice * item.quantity).toLocaleString("ko-KR")}원
        </p>
      </div>

      {/* 수량 조절 */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          aria-label="수량 줄이기"
          onClick={() => updateQuantity(item.id, item.quantity - 1)}
          className="w-8 h-8 border rounded flex items-center justify-center text-lg font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          −
        </button>
        <span className="w-8 text-center">{item.quantity}</span>
        <button
          type="button"
          aria-label="수량 늘리기"
          onClick={() => updateQuantity(item.id, item.quantity + 1)}
          className="w-8 h-8 border rounded flex items-center justify-center text-lg font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          +
        </button>
      </div>

      {/* 삭제 */}
      <button
        type="button"
        aria-label="장바구니에서 삭제"
        onClick={() => removeItem(item.id)}
        className="shrink-0 text-gray-500 hover:text-red-500 px-2 py-1 text-sm rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        삭제
      </button>
    </li>
  );
}
