"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { CartStore, CartItem, AddCartItemInput } from "@/types/cart";

/** 옵션 맵을 키 정렬 후 JSON 직렬화 — 항목 id 생성에 사용 */
function stableStringify(options: Record<string, string>): string {
  const sorted = Object.keys(options)
    .sort()
    .reduce<Record<string, string>>((acc, key) => {
      acc[key] = options[key];
      return acc;
    }, {});
  return JSON.stringify(sorted);
}

/** 상품 ID + 옵션 조합으로 항목 고유 키 생성 */
export function buildCartItemId(
  productId: string,
  selectedOptions: Record<string, string>
): string {
  return `${productId}-${stableStringify(selectedOptions)}`;
}

/**
 * Zustand cart store (sessionStorage persist)
 * skipHydration: true — SSR hydration 불일치 방지.
 * 클라이언트 진입 후 rehydrate() 직접 호출 필요.
 */
export const useCartStore = create<CartStore>()(
  persist(
    (set) => ({
      items: [],

      addItem(input: AddCartItemInput) {
        const id = buildCartItemId(input.productId, input.selectedOptions);
        set((state) => {
          const existing = state.items.find((item) => item.id === id);
          if (existing) {
            // 같은 상품+옵션 조합이면 수량 합산
            return {
              items: state.items.map((item) =>
                item.id === id
                  ? { ...item, quantity: item.quantity + input.quantity }
                  : item
              ),
            };
          }
          const newItem: CartItem = { ...input, id };
          return { items: [...state.items, newItem] };
        });
      },

      updateQuantity(itemId: string, quantity: number) {
        if (quantity <= 0) {
          // 수량이 0 이하이면 삭제
          set((state) => ({
            items: state.items.filter((item) => item.id !== itemId),
          }));
          return;
        }
        set((state) => ({
          items: state.items.map((item) =>
            item.id === itemId ? { ...item, quantity } : item
          ),
        }));
      },

      removeItem(itemId: string) {
        set((state) => ({
          items: state.items.filter((item) => item.id !== itemId),
        }));
      },

      removeItems(itemIds: string[]) {
        const idSet = new Set(itemIds);
        set((state) => ({
          items: state.items.filter((item) => !idSet.has(item.id)),
        }));
      },

      clearAll() {
        set({ items: [] });
      },
    }),
    {
      name: "ai-cart-storage",
      storage: createJSONStorage(() => sessionStorage),
      // SSR 불일치 방지: skipHydration=true로 초기값을 항상 빈 배열로 렌더
      // 클라이언트 마운트 시점에 rehydrate() 호출 필요
      skipHydration: true,
    }
  )
);
