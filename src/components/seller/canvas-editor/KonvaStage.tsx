"use client";

/**
 * KonvaStage — T7: Circle/Star shapes; T8: Context menu; T9: Rich text; T10: Inline edit
 * S2: Multi-select Transformer, Shift+click, multi-drag (imperativeAPI), Marquee selection
 *
 * dragend/transformend 에서만 Zustand 상태 갱신 (K11, SC-001 성능 보장).
 * Scale 정규화: transformend 시 절대 픽셀로 환산 후 scale(1,1) 리셋 (FR-038).
 * Circle/Star: Konva uses center-based x/y; stored elements use top-left → offset applied.
 * RichText: layoutSpans() word-wraps TextSpan[] into lines of Konva Text tokens in a Group.
 * Multi-drag: onDragMove imperativeAPI로 다른 선택 노드 실시간 동기; dragEnd에서만 commit.
 * Marquee: Stage 빈 영역 드래그 → 점선 Rect → mouseup 시 교차 요소 다중선택.
 */

import { useRef, useEffect, useMemo, useState } from "react";
import {
  Stage,
  Layer,
  Rect,
  Text,
  Image as KonvaImage,
  Transformer,
  Group,
  Ellipse,
  Star as KonvaStar,
} from "react-konva";
import type Konva from "konva";
import {
  CANVAS_WIDTH,
  ELEMENT_MIN_SIZE,
  TEXT_LINE_HEIGHT_RATIO,
} from "@/lib/canvas-editor/constants";
import { getImageUrl } from "@/lib/canvas-editor/imageStore";
import type { CanvasElement, TextSpan } from "@/lib/canvas-editor/types";
import useImage from "./hooks/useImage";

interface Props {
  stageRef: React.MutableRefObject<Konva.Stage | null>;
  elements: CanvasElement[];
  canvasHeight: number;
  selectedIds: string[];
  isLocked: boolean;
  editingId: string | null;
  onSelect: (id: string | null, shiftKey: boolean) => void;
  onDragEnd: (id: string, x: number, y: number) => void;
  onTransformEnd: (id: string, updates: Partial<CanvasElement>) => void;
  onContextMenu: (id: string, x: number, y: number) => void;
  onStartEdit: (id: string) => void;
  onMultiDragEnd: (ids: string[], dx: number, dy: number) => void;
  onMarqueeEnd: (ids: string[]) => void;
  onMultiTransformStart: () => void;
}

// ----- Text layout helpers -----

let _measureCtx: CanvasRenderingContext2D | null = null;

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (!_measureCtx) {
    _measureCtx = document.createElement("canvas").getContext("2d");
  }
  return _measureCtx;
}

interface LayoutToken {
  text: string;
  x: number;
  width: number;
  span: TextSpan;
}

interface LayoutLine {
  tokens: LayoutToken[];
  y: number;
}

function measureWord(
  word: string,
  fontSize: number,
  fontWeight: string,
  italic: boolean,
  fontFamily: string,
): number {
  const ctx = getMeasureCtx();
  if (!ctx) return word.length * fontSize * 0.6; // SSR fallback
  ctx.font = `${italic ? "italic " : ""}${fontWeight} ${fontSize}px "${fontFamily}"`;
  return ctx.measureText(word).width;
}

function layoutSpans(
  spans: TextSpan[],
  maxWidth: number,
  fontSize: number,
  fontWeight: string,
  fontFamily: string,
  align: "left" | "center" | "right" = "left",
): { lines: LayoutLine[]; totalHeight: number } {
  const lineHeight = fontSize * TEXT_LINE_HEIGHT_RATIO;

  interface AtomicRun {
    text: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strikethrough: boolean;
    color: string | undefined;
    isNewline: boolean;
  }

  const runs: AtomicRun[] = [];
  for (const span of spans) {
    const parts = span.text.split("\n");
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        runs.push({
          text: "",
          bold: false,
          italic: false,
          underline: false,
          strikethrough: false,
          color: undefined,
          isNewline: true,
        });
      }
      if (parts[i].length > 0) {
        runs.push({
          text: parts[i],
          bold: span.bold ?? false,
          italic: span.italic ?? false,
          underline: span.underline ?? false,
          strikethrough: span.strikethrough ?? false,
          color: span.color,
          isNewline: false,
        });
      }
    }
  }

  const lines: LayoutLine[] = [];
  let currentTokens: LayoutToken[] = [];
  let currentX = 0;
  let currentY = 0;

  function flushLine() {
    lines.push({ tokens: currentTokens, y: currentY });
    currentTokens = [];
    currentX = 0;
    currentY += lineHeight;
  }

  for (const run of runs) {
    if (run.isNewline) {
      flushLine();
      continue;
    }

    const rawWords = run.text.split(" ");
    for (let i = 0; i < rawWords.length; i++) {
      const word = i < rawWords.length - 1 ? rawWords[i] + " " : rawWords[i];
      if (!word) continue;
      const fw = run.bold ? "700" : fontWeight;
      const wordWidth = measureWord(word, fontSize, fw, run.italic, fontFamily);

      if (currentX + wordWidth > maxWidth && currentTokens.length > 0) {
        flushLine();
      }

      currentTokens.push({
        text: word,
        x: currentX,
        width: wordWidth,
        span: {
          text: word,
          bold: run.bold || undefined,
          italic: run.italic || undefined,
          underline: run.underline || undefined,
          strikethrough: run.strikethrough || undefined,
          color: run.color,
        },
      });
      currentX += wordWidth;
    }
  }

  if (currentTokens.length > 0) {
    flushLine();
  }

  if (lines.length === 0) {
    lines.push({ tokens: [], y: 0 });
  }

  // Apply alignment offset per line
  if (align !== "left") {
    for (const line of lines) {
      if (line.tokens.length === 0) continue;
      const lastToken = line.tokens[line.tokens.length - 1];
      const lineWidth = lastToken.x + lastToken.width;
      const offset =
        align === "center"
          ? (maxWidth - lineWidth) / 2
          : maxWidth - lineWidth; // "right"
      for (const token of line.tokens) {
        token.x += offset;
      }
    }
  }

  return { lines, totalHeight: lines.length * lineHeight };
}

// ----- Main KonvaStage -----

export default function KonvaStage({
  stageRef,
  elements,
  canvasHeight,
  selectedIds,
  isLocked,
  editingId,
  onSelect,
  onDragEnd,
  onTransformEnd,
  onContextMenu,
  onStartEdit,
  onMultiDragEnd,
  onMarqueeEnd,
  onMultiTransformStart,
}: Props) {
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const nodesRef = useRef<Map<string, Konva.Node>>(new Map());
  const dragStartPositions = useRef<Map<string, { x: number; y: number }>>(new Map());

  // Marquee state
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const isMarqueeing = useRef(false);
  const marqueeOrigin = useRef<{ x: number; y: number } | null>(null);
  const marqueeJustCompleted = useRef(false);

  // Make stage container focusable for keyboard shortcuts
  useEffect(() => {
    const container = stageRef.current?.container();
    if (container) {
      container.tabIndex = -1;
      container.style.outline = "none";
    }
  }, [stageRef]);

  // Attach transformer to selected nodes
  useEffect(() => {
    if (!transformerRef.current) return;
    const tr = transformerRef.current;

    if (selectedIds.length === 0) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }

    const nodes = selectedIds
      .map((id) => nodesRef.current.get(id))
      .filter((n): n is Konva.Node => n != null);

    if (nodes.length === 0) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }

    if (selectedIds.length === 1) {
      const el = elements.find((e) => e.id === selectedIds[0]);
      if (!el) return;

      if (el.type === "rect") {
        tr.enabledAnchors([
          "top-left", "top-center", "top-right",
          "middle-left", "middle-right",
          "bottom-left", "bottom-center", "bottom-right",
        ]);
        tr.keepRatio(false);
      } else if (el.type === "image") {
        tr.enabledAnchors(["top-left", "top-right", "bottom-left", "bottom-right"]);
        tr.keepRatio(true);
      } else if (el.type === "text") {
        tr.enabledAnchors(["middle-left", "middle-right"]);
        tr.keepRatio(false);
      } else if (el.type === "circle" || el.type === "star") {
        tr.enabledAnchors(["top-left", "top-right", "bottom-left", "bottom-right"]);
        tr.keepRatio(true);
      }

      tr.boundBoxFunc((oldBox, newBox) => {
        if (el.type === "text") {
          if (newBox.width < ELEMENT_MIN_SIZE) {
            return { ...newBox, width: ELEMENT_MIN_SIZE };
          }
          return { ...newBox, height: oldBox.height };
        }
        return {
          ...newBox,
          width: Math.max(ELEMENT_MIN_SIZE, newBox.width),
          height: Math.max(ELEMENT_MIN_SIZE, newBox.height),
        };
      });
    } else {
      // Multi-select: corner anchors with proportional scaling
      tr.enabledAnchors(["top-left", "top-right", "bottom-left", "bottom-right"]);
      tr.keepRatio(true);
      tr.boundBoxFunc((_, newBox) => ({
        ...newBox,
        width: Math.max(ELEMENT_MIN_SIZE, newBox.width),
        height: Math.max(ELEMENT_MIN_SIZE, newBox.height),
      }));
    }

    tr.nodes(nodes);
    tr.getLayer()?.batchDraw();
  }, [selectedIds, elements]);

  const sortedElements = [...elements].sort((a, b) => a.zIndex - b.zIndex);

  return (
    <Stage
      ref={stageRef}
      width={CANVAS_WIDTH}
      height={canvasHeight}
      listening={!isLocked}
      style={{
        border: "1px solid #e2e8f0",
        background: "white",
        display: "block",
        boxShadow: "0 4px 16px 0 rgb(0 0 0 / 0.08)",
      }}
      onMouseDown={(e) => {
        if (isLocked) return;
        if (e.target === e.target.getStage()) {
          const pos = e.target.getStage()?.getPointerPosition();
          if (pos) {
            isMarqueeing.current = true;
            marqueeOrigin.current = pos;
            setMarquee({ x: pos.x, y: pos.y, w: 0, h: 0 });
          }
        }
      }}
      onMouseMove={(e) => {
        if (!isMarqueeing.current || !marqueeOrigin.current) return;
        const pos = e.target.getStage()?.getPointerPosition();
        if (!pos) return;
        const ox = marqueeOrigin.current.x;
        const oy = marqueeOrigin.current.y;
        setMarquee({
          x: Math.min(ox, pos.x),
          y: Math.min(oy, pos.y),
          w: Math.abs(pos.x - ox),
          h: Math.abs(pos.y - oy),
        });
      }}
      onMouseUp={() => {
        if (!isMarqueeing.current) return;
        isMarqueeing.current = false;
        setMarquee((current) => {
          if (current && (current.w > 2 || current.h > 2)) {
            const hitIds = elements
              .filter(
                (el) =>
                  el.x < current.x + current.w &&
                  el.x + el.width > current.x &&
                  el.y < current.y + current.h &&
                  el.y + el.height > current.y,
              )
              .map((el) => el.id);
            if (hitIds.length > 0) {
              marqueeJustCompleted.current = true;
              onMarqueeEnd(hitIds);
              setTimeout(() => {
                marqueeJustCompleted.current = false;
              }, 50);
            }
          }
          return null;
        });
        marqueeOrigin.current = null;
      }}
      onClick={(e) => {
        if (marqueeJustCompleted.current) return;
        if (e.target === e.target.getStage()) {
          onSelect(null, false);
        }
      }}
    >
      <Layer>
        {sortedElements.map((el) => (
          <ElementNode
            key={el.id}
            element={el}
            isSelected={selectedIds.includes(el.id)}
            isLocked={isLocked}
            isEditing={el.id === editingId}
            nodesRef={nodesRef}
            selectedIds={selectedIds}
            dragStartPositions={dragStartPositions}
            onSelect={(shiftKey) => onSelect(el.id, shiftKey)}
            onDragEnd={(x, y) => onDragEnd(el.id, x, y)}
            onMultiDragEnd={onMultiDragEnd}
            onTransformEnd={(updates) => onTransformEnd(el.id, updates)}
            onContextMenu={(x, y) => onContextMenu(el.id, x, y)}
            onStartEdit={() => onStartEdit(el.id)}
          />
        ))}
        {marquee && (
          <Rect
            x={marquee.x}
            y={marquee.y}
            width={marquee.w}
            height={marquee.h}
            stroke="#6366f1"
            strokeWidth={1}
            dash={[4, 4]}
            fill="rgba(99, 102, 241, 0.05)"
            listening={false}
          />
        )}
        <Transformer
          ref={transformerRef}
          onTransformStart={() => {
            // Push history once before multi-select transform begins
            if (selectedIds.length > 1) onMultiTransformStart();
          }}
        />
      </Layer>
    </Stage>
  );
}

// ----- Per-element node -----

interface NodeProps {
  element: CanvasElement;
  isSelected: boolean;
  isLocked: boolean;
  isEditing: boolean;
  nodesRef: React.MutableRefObject<Map<string, Konva.Node>>;
  selectedIds: string[];
  dragStartPositions: React.MutableRefObject<Map<string, { x: number; y: number }>>;
  onSelect: (shiftKey: boolean) => void;
  onDragEnd: (x: number, y: number) => void;
  onMultiDragEnd: (ids: string[], dx: number, dy: number) => void;
  onTransformEnd: (updates: Partial<CanvasElement>) => void;
  onContextMenu: (x: number, y: number) => void;
  onStartEdit: () => void;
}

function ElementNode({
  element,
  isLocked,
  isEditing,
  nodesRef,
  selectedIds,
  dragStartPositions,
  onSelect,
  onDragEnd,
  onMultiDragEnd,
  onTransformEnd,
  onContextMenu,
  onStartEdit,
}: NodeProps) {
  const nodeRef = useRef<Konva.Node | null>(null);

  useEffect(() => {
    if (nodeRef.current) {
      nodesRef.current.set(element.id, nodeRef.current);
    }
    return () => {
      nodesRef.current.delete(element.id);
    };
  }, [element.id, nodesRef]);

  // Shared context menu handler — calls e.evt.preventDefault() then passes client coords
  const handleContextMenu = (e: { evt: { preventDefault(): void; clientX: number; clientY: number } }) => {
    e.evt.preventDefault();
    onContextMenu(e.evt.clientX, e.evt.clientY);
  };

  const isInMultiSelect = selectedIds.includes(element.id) && selectedIds.length > 1;

  // Record Konva positions of all selected nodes at drag start
  function handleDragStart() {
    if (!isInMultiSelect) return;
    dragStartPositions.current.clear();
    for (const id of selectedIds) {
      const node = nodesRef.current.get(id);
      if (node) {
        dragStartPositions.current.set(id, { x: node.x(), y: node.y() });
      }
    }
  }

  // Imperatively move other selected nodes to maintain visual sync during drag
  function handleDragMove(konvaX: number, konvaY: number) {
    if (!isInMultiSelect) return;
    const startPos = dragStartPositions.current.get(element.id);
    if (!startPos) return;
    const dx = konvaX - startPos.x;
    const dy = konvaY - startPos.y;
    for (const id of selectedIds) {
      if (id === element.id) continue;
      const origPos = dragStartPositions.current.get(id);
      const node = nodesRef.current.get(id);
      if (node && origPos) {
        node.x(origPos.x + dx);
        node.y(origPos.y + dy);
      }
    }
  }

  // Commit drag end: multi-select uses delta from start, single uses store coordinates
  // konvaX/Y: the Konva node position (center for circle/star, top-left for others)
  // storeX/Y: the element's store position (top-left for all types)
  function commitDragEnd(konvaX: number, konvaY: number, storeX: number, storeY: number) {
    if (isInMultiSelect) {
      const startPos = dragStartPositions.current.get(element.id);
      if (startPos) {
        // Delta in Konva space === delta in store space for all element types
        onMultiDragEnd(selectedIds, konvaX - startPos.x, konvaY - startPos.y);
      }
      dragStartPositions.current.clear();
    } else {
      onDragEnd(storeX, storeY);
    }
  }

  if (element.type === "rect") {
    return (
      <Rect
        ref={nodeRef as React.MutableRefObject<Konva.Rect | null>}
        id={element.id}
        x={element.x}
        y={element.y}
        rotation={element.rotation}
        draggable={!isLocked}
        width={element.width}
        height={element.height}
        fill={element.color}
        onClick={(e) => onSelect(e.evt.shiftKey)}
        onTap={() => onSelect(false)}
        onContextMenu={handleContextMenu as Parameters<typeof Rect>[0]["onContextMenu"]}
        onDragStart={() => handleDragStart()}
        onDragMove={(e) => handleDragMove(e.target.x(), e.target.y())}
        onDragEnd={(e) => commitDragEnd(e.target.x(), e.target.y(), e.target.x(), e.target.y())}
        onTransformEnd={(e) => {
          const node = e.target;
          const newWidth = Math.max(ELEMENT_MIN_SIZE, Math.round(node.width() * node.scaleX()));
          const newHeight = Math.max(ELEMENT_MIN_SIZE, Math.round(node.height() * node.scaleY()));
          node.scaleX(1);
          node.scaleY(1);
          node.width(newWidth);
          node.height(newHeight);
          onTransformEnd({ x: Math.round(node.x()), y: Math.round(node.y()), width: newWidth, height: newHeight });
        }}
      />
    );
  }

  if (element.type === "circle") {
    // Konva Ellipse uses center coordinates; element stores top-left
    const rx = element.width / 2;
    const ry = element.height / 2;
    return (
      <Ellipse
        ref={nodeRef as React.MutableRefObject<Konva.Ellipse | null>}
        id={element.id}
        x={element.x + rx}
        y={element.y + ry}
        rotation={element.rotation}
        draggable={!isLocked}
        radiusX={rx}
        radiusY={ry}
        fill={element.color}
        onClick={(e) => onSelect(e.evt.shiftKey)}
        onTap={() => onSelect(false)}
        onContextMenu={handleContextMenu as Parameters<typeof Ellipse>[0]["onContextMenu"]}
        onDragStart={() => handleDragStart()}
        onDragMove={(e) => handleDragMove(e.target.x(), e.target.y())}
        onDragEnd={(e) => {
          // Convert center pos back to top-left for store
          commitDragEnd(e.target.x(), e.target.y(), e.target.x() - rx, e.target.y() - ry);
        }}
        onTransformEnd={(e) => {
          const node = e.target as Konva.Ellipse;
          const newWidth = Math.max(
            ELEMENT_MIN_SIZE,
            Math.round(node.radiusX() * 2 * node.scaleX()),
          );
          const newHeight = Math.max(
            ELEMENT_MIN_SIZE,
            Math.round(node.radiusY() * 2 * node.scaleY()),
          );
          node.scaleX(1);
          node.scaleY(1);
          node.radiusX(newWidth / 2);
          node.radiusY(newHeight / 2);
          // Ellipse stores center in Konva; convert to top-left for store
          onTransformEnd({ x: Math.round(node.x() - newWidth / 2), y: Math.round(node.y() - newHeight / 2), width: newWidth, height: newHeight });
        }}
      />
    );
  }

  if (element.type === "star") {
    // Konva Star uses center coordinates; element stores top-left
    const outerR = element.width / 2;
    const innerR = outerR * element.innerRadiusRatio;
    return (
      <KonvaStar
        ref={nodeRef as React.MutableRefObject<Konva.Star | null>}
        id={element.id}
        x={element.x + element.width / 2}
        y={element.y + element.height / 2}
        rotation={element.rotation}
        draggable={!isLocked}
        numPoints={element.numPoints}
        outerRadius={outerR}
        innerRadius={innerR}
        fill={element.color}
        onClick={(e) => onSelect(e.evt.shiftKey)}
        onTap={() => onSelect(false)}
        onContextMenu={handleContextMenu as Parameters<typeof KonvaStar>[0]["onContextMenu"]}
        onDragStart={() => handleDragStart()}
        onDragMove={(e) => handleDragMove(e.target.x(), e.target.y())}
        onDragEnd={(e) => {
          commitDragEnd(
            e.target.x(), e.target.y(),
            e.target.x() - element.width / 2,
            e.target.y() - element.height / 2,
          );
        }}
        onTransformEnd={(e) => {
          const node = e.target as Konva.Star;
          const newOuter = Math.max(
            ELEMENT_MIN_SIZE / 2,
            node.outerRadius() * node.scaleX(),
          );
          node.scaleX(1);
          node.scaleY(1);
          node.outerRadius(newOuter);
          node.innerRadius(newOuter * element.innerRadiusRatio);
          const newSize = Math.round(newOuter * 2);
          // Star stores center in Konva; convert to top-left for store
          onTransformEnd({ x: Math.round(node.x() - newSize / 2), y: Math.round(node.y() - newSize / 2), width: newSize, height: newSize });
        }}
      />
    );
  }

  if (element.type === "text") {
    return (
      <RichTextNode
        element={element}
        isEditing={isEditing}
        isLocked={isLocked}
        nodeRef={nodeRef as React.MutableRefObject<Konva.Group | null>}
        onSelect={onSelect}
        onDragStart={handleDragStart}
        onDragMove={handleDragMove}
        onDragEnd={(x, y) => commitDragEnd(x, y, x, y)}
        onTransformEnd={onTransformEnd}
        onContextMenu={handleContextMenu as Parameters<typeof Group>[0]["onContextMenu"]}
        onStartEdit={onStartEdit}
      />
    );
  }

  if (element.type === "image") {
    return (
      <ImageNode
        element={element}
        nodeRef={nodeRef as React.MutableRefObject<Konva.Image | null>}
        isLocked={isLocked}
        onSelect={onSelect}
        onDragStart={handleDragStart}
        onDragMove={handleDragMove}
        onDragEnd={(x, y) => commitDragEnd(x, y, x, y)}
        onTransformEnd={onTransformEnd}
        onContextMenu={handleContextMenu as Parameters<typeof KonvaImage>[0]["onContextMenu"]}
      />
    );
  }

  return null;
}

// ----- Rich text node (T9, T10) -----

function RichTextNode({
  element,
  isEditing,
  isLocked,
  nodeRef,
  onSelect,
  onDragStart,
  onDragMove,
  onDragEnd,
  onTransformEnd,
  onContextMenu,
  onStartEdit,
}: {
  element: Extract<CanvasElement, { type: "text" }>;
  isEditing: boolean;
  isLocked: boolean;
  nodeRef: React.MutableRefObject<Konva.Group | null>;
  onSelect: (shiftKey: boolean) => void;
  onDragStart: () => void;
  onDragMove: (x: number, y: number) => void;
  onDragEnd: (x: number, y: number) => void;
  onTransformEnd: (updates: Partial<CanvasElement>) => void;
  onContextMenu: Parameters<typeof Group>[0]["onContextMenu"];
  onStartEdit: () => void;
}) {
  const layout = useMemo(
    () =>
      layoutSpans(
        element.spans,
        element.width,
        element.fontSize,
        element.fontWeight,
        "Noto Sans KR",
        element.align ?? "left",
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [element.spans, element.width, element.fontSize, element.fontWeight, element.align],
  );

  return (
    <Group
      ref={nodeRef}
      id={element.id}
      x={element.x}
      y={element.y}
      rotation={element.rotation}
      draggable={!isLocked}
      visible={!isEditing}
      width={element.width}
      height={layout.totalHeight}
      onClick={(e) => onSelect(e.evt.shiftKey)}
      onTap={() => onSelect(false)}
      onContextMenu={onContextMenu}
      onDblClick={onStartEdit}
      onDblTap={onStartEdit}
      onDragStart={() => onDragStart()}
      onDragMove={(e) => onDragMove(e.target.x(), e.target.y())}
      onDragEnd={(e) => onDragEnd(e.target.x(), e.target.y())}
      onTransform={(e) => {
        // Normalize scale in real-time so text doesn't stretch (FR-038)
        const node = e.target as unknown as Konva.Group;
        const newWidth = Math.max(ELEMENT_MIN_SIZE, node.width() * node.scaleX());
        node.scaleX(1);
        node.scaleY(1);
        node.width(newWidth);
      }}
      onTransformEnd={(e) => {
        const node = e.target as unknown as Konva.Group;
        const newWidth = Math.max(
          ELEMENT_MIN_SIZE,
          Math.round(node.width() * node.scaleX()),
        );
        node.scaleX(1);
        node.scaleY(1);
        node.width(newWidth);
        onTransformEnd({ x: Math.round(node.x()), width: newWidth });
      }}
    >
      {/* Transparent rect anchors the Group bounding box for Transformer.
          hitFunc ensures the entire area is hit-testable even with transparent fill,
          so the user can click/drag from any point in the text box (not only on glyphs). */}
      <Rect
        width={element.width}
        height={layout.totalHeight}
        fill="transparent"
        hitFunc={(context, shape) => {
          context.beginPath();
          context.rect(0, 0, shape.width(), shape.height());
          context.closePath();
          context.fillStrokeShape(shape);
        }}
      />
      {layout.lines.map((line, lineIdx) =>
        line.tokens.map((token, tokenIdx) => {
          // Apply element-level fontWeight (300/400/700) plus span-level bold/italic.
          // Konva fontStyle maps directly to CSS font shorthand prefix, so numeric
          // weights ("300 24px 'Noto Sans KR'") are valid Canvas 2D font strings.
          const effectiveWeight = token.span.bold ? "700" : element.fontWeight;
          const fontStyle = token.span.italic
            ? `italic ${effectiveWeight}`
            : effectiveWeight;
          const textDeco = [
            token.span.underline ? "underline" : "",
            token.span.strikethrough ? "line-through" : "",
          ]
            .filter(Boolean)
            .join(" ") || "none";
          return (
            <Text
              key={`${lineIdx}-${tokenIdx}`}
              x={token.x}
              y={line.y}
              text={token.text}
              fontSize={element.fontSize}
              fontFamily="Noto Sans KR"
              fontStyle={fontStyle}
              textDecoration={textDeco}
              fill={token.span.color ?? element.color}
              listening={false}
            />
          );
        }),
      )}
    </Group>
  );
}

// ----- Image node -----

function ImageNode({
  element,
  nodeRef,
  isLocked,
  onSelect,
  onDragStart,
  onDragMove,
  onDragEnd,
  onTransformEnd,
  onContextMenu,
}: {
  element: Extract<CanvasElement, { type: "image" }>;
  nodeRef: React.MutableRefObject<Konva.Image | null>;
  isLocked: boolean;
  onSelect: (shiftKey: boolean) => void;
  onDragStart: () => void;
  onDragMove: (x: number, y: number) => void;
  onDragEnd: (x: number, y: number) => void;
  onTransformEnd: (updates: Partial<CanvasElement>) => void;
  onContextMenu: Parameters<typeof KonvaImage>[0]["onContextMenu"];
}) {
  const imageUrl = getImageUrl(element.imageId);
  const [image] = useImage(imageUrl ?? "");

  return (
    <KonvaImage
      ref={nodeRef}
      id={element.id}
      x={element.x}
      y={element.y}
      rotation={element.rotation}
      draggable={!isLocked}
      image={image}
      width={element.width}
      height={element.height}
      onClick={(e) => onSelect(e.evt.shiftKey)}
      onTap={() => onSelect(false)}
      onContextMenu={onContextMenu}
      onDragStart={() => onDragStart()}
      onDragMove={(e) => onDragMove(e.target.x(), e.target.y())}
      onDragEnd={(e) => onDragEnd(e.target.x(), e.target.y())}
      onTransformEnd={(e) => {
        const node = e.target;
        const newWidth = Math.max(
          ELEMENT_MIN_SIZE,
          Math.round(node.width() * node.scaleX()),
        );
        const newHeight = Math.max(
          ELEMENT_MIN_SIZE,
          Math.round(node.height() * node.scaleY()),
        );
        node.scaleX(1);
        node.scaleY(1);
        node.width(newWidth);
        node.height(newHeight);
        onTransformEnd({ x: Math.round(node.x()), y: Math.round(node.y()), width: newWidth, height: newHeight });
      }}
    />
  );
}
