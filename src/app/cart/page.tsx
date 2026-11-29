"use client";

// CartPage는 Zustand(sessionStorage)에서 items를 읽으므로 Client Component
// SSR에서는 items가 없으므로 skipHydration과 함께 클라이언트에서만 렌더

import Link from "next/link";
import CartItemList from "@/components/cart/CartItemList";
import EmptyCart from "@/components/cart/EmptyCart";
import { useCartStore } from "@/lib/cart/store";
import { useEffect, useState } from "react";

export default function CartPage() {
  // SSR hydration mismatch 방지: 초기 렌더는 빈 items, 클라이언트에서 store 로드
  const [mounted, setMounted] = useState(false);
  const items = useCartStore((s) => s.items);

  useEffect(() => {
    // skipHydration: true 이므로 클라이언트에서 직접 rehydrate 호출
    useCartStore.persist.rehydrate();
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div className="p-4">
        <h1 className="text-xl font-bold mb-4">장바구니</h1>
      </div>
    );
  }

  return (
    <div className="p-4 max-w-full overflow-x-hidden">
      <h1 className="text-xl font-bold mb-4">장바구니</h1>

      {items.length === 0 ? (
        <EmptyCart />
      ) : (
        <>
          <CartItemList items={items} />
          <div className="mt-6">
            <Link
              href="/checkout?source=cart"
              className="block w-full text-center bg-blue-600 text-white py-4 rounded font-semibold text-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              주문하기
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
