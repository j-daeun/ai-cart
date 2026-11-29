/** S3: 장바구니 관련 타입 */

export interface CartItem {
  /** 항목 고유 키: `${productId}-${stableStringify(sortedSelectedOptions)}` */
  id: string;
  productId: string;
  productName: string;
  productPrice: number; // 단가 (KRW)
  selectedOptions: Record<string, string>; // { "색상": "레드", "사이즈": "M" }
  quantity: number; // ≥ 1
  thumbnailUrl: string | null;
}

export interface AddCartItemInput {
  productId: string;
  productName: string;
  productPrice: number;
  selectedOptions: Record<string, string>;
  quantity: number;
  thumbnailUrl: string | null;
}

export interface CartStore {
  items: CartItem[];
  addItem(input: AddCartItemInput): void;
  updateQuantity(itemId: string, quantity: number): void;
  removeItem(itemId: string): void;
  removeItems(itemIds: string[]): void; // 결제 성공 후 주문 항목만 제거
  clearAll(): void;
}
