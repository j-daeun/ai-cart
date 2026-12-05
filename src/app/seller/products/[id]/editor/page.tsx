/**
 * GET /seller/products/{id}/editor?token={token}
 *
 * 셀러 상세 이미지 편집기 — Server Component.
 * token 불일치·UUID 형식 오류 → notFound(). 상품 없음 → 오류 안내.
 * 정상 → CanvasEditor Client Component를 ssr:false 로 렌더.
 *
 * contracts/editor-route.md §편집기 페이지 참조.
 */

import { notFound } from "next/navigation";
import dynamic from "next/dynamic";
import { fetchProductForUpload } from "@/lib/products/queries";

// SSR 불가 (Konva requires browser canvas API) — plan.md §Constraints
const CanvasEditor = dynamic(
  () => import("@/components/seller/canvas-editor/CanvasEditor"),
  { ssr: false },
);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string }>;
}

export default async function SellerEditorPage({ params, searchParams }: Props) {
  const { id: productId } = await params;
  const { token } = await searchParams;

  // 토큰 불일치 → 404 (FR-001, contracts/editor-route.md)
  if (token !== process.env.SELLER_UPLOAD_TOKEN) {
    notFound();
  }

  // UUID 형식 아님 → 404
  if (!UUID_REGEX.test(productId)) {
    notFound();
  }

  const product = await fetchProductForUpload(productId);

  // 상품 없음 → 오류 안내
  if (!product) {
    return (
      <div className="p-4">
        <p className="mb-4">상품을 찾을 수 없습니다.</p>
        <a href="/" className="text-blue-600 underline">
          홈으로 돌아가기
        </a>
      </div>
    );
  }

  return (
    <CanvasEditor
      productId={productId}
      uploadToken={token as string}
    />
  );
}
