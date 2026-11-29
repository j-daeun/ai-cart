import Link from "next/link";

export default function EmptyCart() {
  return (
    <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
      <p className="text-gray-500 text-lg mb-6">장바구니가 비어있습니다</p>
      <Link
        href="/"
        className="text-blue-600 underline text-sm rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        쇼핑 계속하기
      </Link>
    </div>
  );
}
