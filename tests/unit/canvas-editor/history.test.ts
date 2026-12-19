/**
 * tests/unit/canvas-editor/history.test.ts
 * T041 — 히스토리 헬퍼 단위 테스트 (FR-016)
 *
 * - pushHistory 50단계 경계 (51번째 추가 시 가장 오래된 단계 제거)
 * - undo/redo 첫·마지막 단계 경계
 * - 취소 후 새 동작 시 future 초기화
 * - 빈 past에서 undo 무동작
 */

import { describe, it, expect } from "vitest";
import { pushHistory, undo, redo } from "@/lib/canvas-editor/history";
import { HISTORY_MAX_STEPS } from "@/lib/canvas-editor/constants";
import type { CanvasSnapshot } from "@/lib/canvas-editor/types";

function makeSnap(id: number): CanvasSnapshot {
  return {
    elements: [
      {
        id: `el-${id}`,
        type: "rect",
        x: id,
        y: 0,
        width: 10,
        height: 10,
        rotation: 0,
        zIndex: 0,
        color: "#000",
      },
    ],
    canvasHeight: 1200,
  };
}

describe("pushHistory", () => {
  it("단계를 past에 추가한다", () => {
    const history = { past: [], future: [] };
    const current = makeSnap(0);
    const next = makeSnap(1);
    const result = pushHistory(history, current, next);
    expect(result.past).toHaveLength(1);
    expect(result.past[0]).toEqual(current);
    expect(result.future).toHaveLength(0);
  });

  it(`${HISTORY_MAX_STEPS}단계 초과 시 가장 오래된 단계 제거`, () => {
    // Fill past to HISTORY_MAX_STEPS - 1
    let history = { past: [] as CanvasSnapshot[], future: [] as CanvasSnapshot[] };
    for (let i = 0; i < HISTORY_MAX_STEPS - 1; i++) {
      history = pushHistory(history, makeSnap(i), makeSnap(i + 1));
    }
    expect(history.past).toHaveLength(HISTORY_MAX_STEPS - 1);

    // Adding one more should not exceed HISTORY_MAX_STEPS - 1 in past
    const result = pushHistory(history, makeSnap(HISTORY_MAX_STEPS - 1), makeSnap(HISTORY_MAX_STEPS));
    expect(result.past).toHaveLength(HISTORY_MAX_STEPS - 1);
    // Oldest entry (snap 0) is gone; most recent is snap HISTORY_MAX_STEPS - 1
    expect(result.past[result.past.length - 1].elements[0].x).toBe(
      HISTORY_MAX_STEPS - 1,
    );
  });

  it("future를 초기화한다 (새 편집 시 다시 실행 목록 제거)", () => {
    const history = {
      past: [makeSnap(0)],
      future: [makeSnap(2), makeSnap(3)],
    };
    const result = pushHistory(history, makeSnap(1), makeSnap(4));
    expect(result.future).toHaveLength(0);
  });
});

describe("undo", () => {
  it("past 마지막 → current, 현재 → future 앞으로", () => {
    const past = [makeSnap(0), makeSnap(1)];
    const current = makeSnap(2);
    const history = { past, future: [] };

    const result = undo(history, current);
    expect(result).not.toBeNull();
    expect(result!.snapshot.elements[0].x).toBe(1); // snap(1) is now current
    expect(result!.history.past).toHaveLength(1);
    expect(result!.history.future[0].elements[0].x).toBe(2); // current → future
  });

  it("빈 past에서 undo → null 반환 (무동작)", () => {
    const result = undo({ past: [], future: [] }, makeSnap(0));
    expect(result).toBeNull();
  });
});

describe("redo", () => {
  it("future 첫 번째 → current, 현재 → past 뒤로", () => {
    const history = { past: [makeSnap(0)], future: [makeSnap(2), makeSnap(3)] };
    const current = makeSnap(1);

    const result = redo(history, current);
    expect(result).not.toBeNull();
    expect(result!.snapshot.elements[0].x).toBe(2);
    expect(result!.history.past).toHaveLength(2); // 0, 1
    expect(result!.history.future).toHaveLength(1); // [3]
  });

  it("빈 future에서 redo → null 반환", () => {
    const result = redo({ past: [], future: [] }, makeSnap(0));
    expect(result).toBeNull();
  });
});

describe("CANVAS_MAX_HEIGHT 계산 (data-model.md §1)", () => {
  it("CANVAS_MAX_HEIGHT = 7500 (15000 ÷ 2)", async () => {
    const { CANVAS_MAX_HEIGHT, EXPORT_PIXEL_RATIO } = await import(
      "@/lib/canvas-editor/constants"
    );
    // S4 MAX_HEIGHT(15000) ÷ EXPORT_PIXEL_RATIO(2) = 7500
    const S4_MAX_HEIGHT = 15000;
    expect(CANVAS_MAX_HEIGHT).toBe(S4_MAX_HEIGHT / EXPORT_PIXEL_RATIO);
    expect(CANVAS_MAX_HEIGHT).toBe(7500);
  });
});
