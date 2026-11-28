import type { CheckoutItemInput } from "@/types/order";

interface OrderSummaryProps {
  items: CheckoutItemInput[];
}

export default function OrderSummary({ items }: OrderSummaryProps) {
  const total = items.reduce((sum, item) => sum + item.productPrice * item.quantity, 0);

  return (
    <section className="mb-6">
      <h2 className="text-lg font-bold mb-3">주문 상품</h2>
      <ul className="divide-y border rounded">
        {items.map((item, idx) => {
          const optionLabels = Object.entries(item.selectedOptions)
            .map(([k, v]) => `${k}: ${v}`)
            .join(", ");
          return (
            <li key={idx} className="p-3">
              <p className="font-medium">{item.productName}</p>
              {optionLabels && (
                <p className="text-sm text-gray-500">{optionLabels}</p>
              )}
              <div className="flex justify-between text-sm mt-1">
                <span>수량 {item.quantity}</span>
                <span>
                  {(item.productPrice * item.quantity).toLocaleString("ko-KR")}원
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex justify-between font-semibold text-lg mt-3 py-2 border-t">
        <span>총 금액</span>
        <span>{total.toLocaleString("ko-KR")}원</span>
      </div>
    </section>
  );
}
