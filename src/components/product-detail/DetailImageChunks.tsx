/**
 * src/components/product-detail/DetailImageChunks.tsx
 *
 * Server Component — 분할된 긴 상세 이미지 조각을 순서대로 렌더링한다.
 *
 * - chunks가 빈 배열이면 null 반환 (FR-007)
 * - 첫 조각(sequence=0): loading="eager" (우선 표시, SC-001)
 * - 나머지 조각: loading="lazy" (지연 로딩, 대역폭 절약)
 * - width/height 속성 명시: 브라우저가 로딩 전 공간 확보 → CLS 방지 (FR-004, SC-002)
 * - display:block (className="w-full h-auto block"): img 하단 baseline gap 제거 (FR-005)
 */

import type { DetailImageChunk } from "@/types/product";

interface Props {
  chunks: DetailImageChunk[];
  productName: string;
}

export default function DetailImageChunks({ chunks, productName }: Props) {
  if (chunks.length === 0) {
    return null;
  }

  return (
    <div role="img" aria-label={`${productName} 상세 이미지`}>
      {chunks.map((chunk, i) => (
        <img
          key={chunk.sequence}
          src={chunk.url}
          alt=""
          width={chunk.width}
          height={chunk.height}
          loading={i === 0 ? "eager" : "lazy"}
          className="w-full h-auto block"
        />
      ))}
    </div>
  );
}
