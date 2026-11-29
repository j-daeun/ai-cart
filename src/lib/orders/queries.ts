"use client";

import { useQuery } from "@tanstack/react-query";
import type { OrderStatusResponse } from "@/types/order";

/** GET /api/orders/[orderNumber] 호출 */
export async function fetchOrderStatus(
  orderNumber: string
): Promise<OrderStatusResponse> {
  const res = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`fetchOrderStatus failed: ${res.status}`);
  }
  return res.json() as Promise<OrderStatusResponse>;
}

/**
 * useOrderStatus
 * 지수 백오프 폴링: 2000ms 시작, 2× 배수, 최대 30000ms 상한
 * status가 unknown/pending이면 계속 폴링, 그 외 중지
 */
export function useOrderStatus(orderNumber: string) {
  return useQuery({
    queryKey: ["orderStatus", orderNumber],
    queryFn: () => fetchOrderStatus(orderNumber),
    // refetchInterval: 현재 데이터 기반으로 동적 계산
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return 2000;
      // unknown / pending이 아니면 폴링 중지
      if (data.status !== "unknown" && data.status !== "pending") return false;
      return computeBackoffInterval(query.state.dataUpdateCount);
    },
    staleTime: 0,
  });
}

/** 지수 백오프 간격 계산 */
function computeBackoffInterval(updateCount: number): number {
  // 2s → 4s → 8s → 16s → 30s(상한)
  const ms = Math.min(2000 * Math.pow(2, updateCount), 30000);
  return ms;
}
