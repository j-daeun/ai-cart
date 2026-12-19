/**
 * src/lib/detail-image/pipeline.test.ts
 *
 * processDetailImage 파이프라인 단위 테스트.
 * sharp 모킹으로 Storage I/O 없이 실행.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { processDetailImage, PipelineError, CHUNK_HEIGHT } from "./pipeline";

// ---------------------------------------------------------------------------
// sharp 모킹
// ---------------------------------------------------------------------------

vi.mock("sharp", () => {
  const makeSharp = vi.fn();
  return { default: makeSharp };
});

import sharpLib from "sharp";
const mockSharp = vi.mocked(sharpLib);

// ---------------------------------------------------------------------------
// Supabase 클라이언트 모킹 헬퍼
// ---------------------------------------------------------------------------

function makeMockSupabase({
  downloadBuffer = Buffer.alloc(100),
  downloadError = null,
  uploadError = null,
}: {
  downloadBuffer?: Buffer;
  downloadError?: { message: string } | null;
  uploadError?: { message: string } | null;
} = {}): SupabaseClient {
  const mockPublicUrl = "https://example.com/chunk.webp";

  return {
    storage: {
      from: () => ({
        download: vi.fn().mockResolvedValue({
          data: downloadError
            ? null
            : new Blob([new Uint8Array(downloadBuffer)]),
          error: downloadError,
        }),
        upload: vi.fn().mockResolvedValue({ error: uploadError }),
        getPublicUrl: vi.fn().mockReturnValue({
          data: { publicUrl: mockPublicUrl },
        }),
      }),
    },
  } as unknown as SupabaseClient;
}

// ---------------------------------------------------------------------------
// sharp 모킹 헬퍼: 주어진 width/height로 성공하는 체인 반환
// ---------------------------------------------------------------------------

function setupSharpSuccess(
  width: number,
  height: number,
  chunkBufferFactory = () => Buffer.alloc(50)
): void {
  mockSharp.mockImplementation(
    () =>
      ({
        metadata: vi.fn().mockResolvedValue({ format: "jpeg", width, height }),
        extract: vi.fn().mockReturnThis(),
        webp: vi.fn().mockReturnThis(),
        toBuffer: vi.fn().mockResolvedValue(chunkBufferFactory()),
      }) as unknown as ReturnType<typeof sharpLib>
  );
}

// ---------------------------------------------------------------------------
// 테스트
// ---------------------------------------------------------------------------

describe("processDetailImage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ----- 조각 수 계산 -----

  it("5000px 이미지 → 5조각 (각 1200px, 마지막 조각 높이=200)", async () => {
    const imgHeight = 5000;
    const imgWidth = 800;
    setupSharpSuccess(imgWidth, imgHeight);

    const supabase = makeMockSupabase();
    const results = await processDetailImage(supabase, {
      storagePath: "detail-originals/p1/u1",
      productId: "p1",
      uploadId: "u1",
    });

    expect(results).toHaveLength(5);
    expect(results[0].height).toBe(CHUNK_HEIGHT); // 1200
    expect(results[1].height).toBe(CHUNK_HEIGHT);
    expect(results[2].height).toBe(CHUNK_HEIGHT);
    expect(results[3].height).toBe(CHUNK_HEIGHT);
    expect(results[4].height).toBe(200); // 5000 - 4*1200 = 200
  });

  it("조각 수: Math.ceil(height / CHUNK_HEIGHT)", async () => {
    // 정확히 나누어 떨어지는 경우: 2400px → 2조각
    setupSharpSuccess(800, 2400);
    const supabase = makeMockSupabase();
    const r1 = await processDetailImage(supabase, {
      storagePath: "s",
      productId: "p",
      uploadId: "u",
    });
    expect(r1).toHaveLength(2);
    expect(r1[1].height).toBe(CHUNK_HEIGHT); // 마지막도 1200

    // 1px → 1조각
    vi.clearAllMocks();
    setupSharpSuccess(800, 1);
    const r2 = await processDetailImage(makeMockSupabase(), {
      storagePath: "s",
      productId: "p",
      uploadId: "u",
    });
    expect(r2).toHaveLength(1);
    expect(r2[0].height).toBe(1);
  });

  // ----- 치수 합산 오차 (SC-004) -----

  it("모든 조각 height 합산 = 원본 height (오차 없음)", async () => {
    const imgHeight = 5000;
    setupSharpSuccess(800, imgHeight);
    const supabase = makeMockSupabase();
    const results = await processDetailImage(supabase, {
      storagePath: "s",
      productId: "p",
      uploadId: "u",
    });

    const totalHeight = results.reduce((sum, c) => sum + c.height, 0);
    expect(Math.abs(totalHeight - imgHeight)).toBeLessThanOrEqual(10); // SC-004: ≤10px
  });

  // ----- height_exceeded -----

  it("세로 길이 > 15000px → PipelineError('height_exceeded')", async () => {
    setupSharpSuccess(800, 15001);
    const supabase = makeMockSupabase();

    await expect(
      processDetailImage(supabase, {
        storagePath: "s",
        productId: "p",
        uploadId: "u",
      })
    ).rejects.toMatchObject({
      name: "PipelineError",
      code: "height_exceeded",
    });
  });

  it("세로 길이 = 15000px → 정상 처리", async () => {
    setupSharpSuccess(800, 15000);
    const supabase = makeMockSupabase();
    const results = await processDetailImage(supabase, {
      storagePath: "s",
      productId: "p",
      uploadId: "u",
    });
    expect(results.length).toBeGreaterThan(0);
  });

  // ----- file_problem -----

  it("sharp.metadata() 오류 → PipelineError('file_problem')", async () => {
    mockSharp.mockImplementation(
      () =>
        ({
          metadata: vi.fn().mockRejectedValue(new Error("corrupt")),
        }) as unknown as ReturnType<typeof sharpLib>
    );

    await expect(
      processDetailImage(makeMockSupabase(), {
        storagePath: "s",
        productId: "p",
        uploadId: "u",
      })
    ).rejects.toMatchObject({
      name: "PipelineError",
      code: "file_problem",
    });
  });

  it("지원하지 않는 format (tiff) → PipelineError('file_problem')", async () => {
    mockSharp.mockImplementation(
      () =>
        ({
          metadata: vi.fn().mockResolvedValue({ format: "tiff", width: 800, height: 1000 }),
        }) as unknown as ReturnType<typeof sharpLib>
    );

    await expect(
      processDetailImage(makeMockSupabase(), {
        storagePath: "s",
        productId: "p",
        uploadId: "u",
      })
    ).rejects.toMatchObject({
      name: "PipelineError",
      code: "file_problem",
    });
  });

  // ----- processing_error -----

  it("extract()·webp() 오류 → PipelineError('processing_error')", async () => {
    mockSharp.mockImplementation(
      () =>
        ({
          metadata: vi.fn().mockResolvedValue({ format: "jpeg", width: 800, height: 1000 }),
          extract: vi.fn().mockReturnThis(),
          webp: vi.fn().mockReturnThis(),
          toBuffer: vi.fn().mockRejectedValue(new Error("sharp extract failed")),
        }) as unknown as ReturnType<typeof sharpLib>
    );

    await expect(
      processDetailImage(makeMockSupabase(), {
        storagePath: "s",
        productId: "p",
        uploadId: "u",
      })
    ).rejects.toMatchObject({
      name: "PipelineError",
      code: "processing_error",
    });
  });

  // ----- 반환값 형태 -----

  it("결과 배열: sequence 오름차순, 각 항목에 width·height·storagePath·publicUrl", async () => {
    setupSharpSuccess(800, 2500);
    const supabase = makeMockSupabase();
    const results = await processDetailImage(supabase, {
      storagePath: "s",
      productId: "prod-1",
      uploadId: "upload-1",
    });

    expect(results).toHaveLength(3); // ceil(2500/1200) = 3
    for (let i = 0; i < results.length; i++) {
      expect(results[i].sequence).toBe(i);
      expect(results[i].width).toBe(800);
      expect(results[i].storagePath).toBe(`detail-chunks/prod-1/upload-1/${i}.webp`);
      expect(typeof results[i].publicUrl).toBe("string");
    }
  });
});
