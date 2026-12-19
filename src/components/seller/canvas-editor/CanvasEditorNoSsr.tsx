"use client";

/**
 * CanvasEditorNoSsr — Server Component에서 CanvasEditor를 ssr:false로 로드하기 위한 래퍼.
 * Next.js 15: `ssr: false`는 Client Component에서만 사용 가능.
 */

import dynamic from "next/dynamic";

const CanvasEditorNoSsr = dynamic(
  () => import("@/components/seller/canvas-editor/CanvasEditor"),
  { ssr: false },
);

export default CanvasEditorNoSsr;
