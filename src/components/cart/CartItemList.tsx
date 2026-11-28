import type { CartItem } from "@/types/cart";
import CartItemRow from "./CartItemRow";

interface CartItemListProps {
  items: CartItem[];
}

export default function CartItemList({ items }: CartItemListProps) {
  const total = items.reduce((sum, item) => sum + item.productPrice * item.quantity, 0);

  return (
    <div>
      <ul className="divide-y">
        {items.map((item) => (
          <CartItemRow key={item.id} item={item} />
        ))}
      </ul>

      {/* 총 금액 */}
      <div className="flex justify-between items-center py-4 border-t mt-2 font-semibold text-lg">
        <span>총 금액</span>
        <span>{total.toLocaleString("ko-KR")}원</span>
      </div>
    </div>
  );
}
