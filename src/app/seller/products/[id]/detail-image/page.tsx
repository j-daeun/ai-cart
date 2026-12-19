/**
 * GET /seller/products/{id}/detail-image?token={token}
 *
 * 셀러 상세 이미지 업로드 화면 — Server Component.
 * token 불일치·UUID 형식 오류 → notFound(). 상품 없음 → 오류 안내.
 *
 * contracts/seller-upload-api.md §셀러 업로드 화면 조회 엔드포인트 참조.
 */

import { notFound } from "next/navigation";
import { fetchProductForUpload } from "@/lib/products/queries";
import UploadForm from "@/components/seller/detail-image/UploadForm";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string }>;
}

export default async function SellerDetailImagePage({
  params,
  searchParams,
}: Props) {
  const { id: productId } = await params;
  const { token } = await searchParams;

  // 토큰 불일치 → 404
  if (token !== process.env.SELLER_UPLOAD_TOKEN) {
    notFound();
  }

  // UUID 형식 아님 → 404
  if (!UUID_REGEX.test(productId)) {
    notFound();
  }

  const product = await fetchProductForUpload(productId);

  // 상품 없음 → 오류 안내 (FR-023)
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
    <div className="max-w-lg mx-auto p-4">
      {/* 상품 정보 (FR-009) */}
      <div className="flex items-center gap-3 mb-6">
        {product.thumbnailUrl && (
          <img
            src={product.thumbnailUrl}
            alt={product.name}
            width={64}
            height={64}
            className="w-16 h-16 object-cover rounded"
          />
        )}
        <h1 className="text-lg font-bold">{product.name}</h1>
      </div>

      <UploadForm productId={productId} uploadToken={token} />
    </div>
  );
}
