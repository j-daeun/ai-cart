"use client";

/**
 * KonvaStage — Konva Stage + Layer + 요소별 노드 + Transformer
 *
 * dragend/transformend 에서만 Zustand 상태 갱신 (K11 선정안, SC-001 성능 보장).
 * Scale 정규화: transformend 시 절대 픽셀로 환산 후 scale(1,1) 리셋 (FR-038).
 */

import { useRef, useEffect } from "react";
import { Stage, Layer, Rect, Text, Image as KonvaImage, Transformer } from "react-konva";
import type Konva from "konva";
import { CANVAS_WIDTH, ELEMENT_MIN_SIZE } from "@/lib/canvas-editor/constants";
import { getImageUrl } from "@/lib/canvas-editor/imageStore";
import type { CanvasElement } from "@/lib/canvas-editor/types";
import useImage from "./hooks/useImage";

interface Props {
  stageRef: React.MutableRefObject<Konva.Stage | null>;
  elements: CanvasElement[];
  canvasHeight: number;
  selectedId: string | null;
  isLocked: boolean;
  onSelect: (id: string | null) => void;
  onDragEnd: (id: string, x: number, y: number) => void;
  onTransformEnd: (id: string, updates: Partial<CanvasElement>) => void;
}

export default function KonvaStage({
  stageRef,
  elements,
  canvasHeight,
  selectedId,
  isLocked,
  onSelect,
  onDragEnd,
  onTransformEnd,
}: Props) {
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const nodesRef = useRef<Map<string, Konva.Node>>(new Map());

  // Make stage container programmatically focusable so keyboard shortcuts work after selection
  useEffect(() => {
    const container = stageRef.current?.container();
    if (container) {
      container.tabIndex = -1;
      container.style.outline = "none";
    }
  }, [stageRef]);

  // Attach transformer to selected node
  useEffect(() => {
    if (!transformerRef.current) return;
    if (!selectedId) {
      transformerRef.current.nodes([]);
      transformerRef.current.getLayer()?.batchDraw();
      return;
    }
    const node = nodesRef.current.get(selectedId);
    if (node) {
      const el = elements.find((e) => e.id === selectedId);
      if (!el) return;

      // Configure transformer per element type (plan.md §6)
      const tr = transformerRef.current;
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
      }

      // Min size clamping via boundBoxFunc (FR-037)
      tr.boundBoxFunc((oldBox, newBox) => {
        if (el.type === "text") {
          // Text: width-only resize, height immutable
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

      tr.nodes([node]);
      tr.getLayer()?.batchDraw();
    }
  }, [selectedId, elements]);

  const sortedElements = [...elements].sort((a, b) => a.zIndex - b.zIndex);

  return (
    <Stage
      ref={stageRef}
      width={CANVAS_WIDTH}
      height={canvasHeight}
      listening={!isLocked}
      style={{ border: "1px solid #e2e8f0", background: "white", display: "block", boxShadow: "0 4px 16px 0 rgb(0 0 0 / 0.08)" }}
      onClick={(e) => {
        // Click on empty stage area deselects
        if (e.target === e.target.getStage()) {
          onSelect(null);
        }
      }}
    >
      <Layer>
        {sortedElements.map((el) => (
          <ElementNode
            key={el.id}
            element={el}
            isSelected={el.id === selectedId}
            isLocked={isLocked}
            nodesRef={nodesRef}
            onSelect={() => onSelect(el.id)}
            onDragEnd={(x, y) => onDragEnd(el.id, x, y)}
            onTransformEnd={(updates) => onTransformEnd(el.id, updates)}
          />
        ))}
        <Transformer ref={transformerRef} />
      </Layer>
    </Stage>
  );
}

// ----- Per-element node -----

interface NodeProps {
  element: CanvasElement;
  isSelected: boolean;
  isLocked: boolean;
  nodesRef: React.MutableRefObject<Map<string, Konva.Node>>;
  onSelect: () => void;
  onDragEnd: (x: number, y: number) => void;
  onTransformEnd: (updates: Partial<CanvasElement>) => void;
}

function ElementNode({
  element,
  isLocked,
  nodesRef,
  onSelect,
  onDragEnd,
  onTransformEnd,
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

  const commonProps = {
    id: element.id,
    x: element.x,
    y: element.y,
    rotation: element.rotation,
    draggable: !isLocked,
    onClick: onSelect,
    onTap: onSelect,
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => {
      onDragEnd(e.target.x(), e.target.y());
    },
    onTransformEnd: (e: Konva.KonvaEventObject<Event>) => {
      const node = e.target;
      if (element.type === "text") {
        // Text: only width changes (FR-011, FR-038)
        const newWidth = Math.max(
          ELEMENT_MIN_SIZE,
          Math.round(node.width() * node.scaleX()),
        );
        node.scaleX(1);
        node.scaleY(1);
        node.width(newWidth);
        onTransformEnd({ width: newWidth });
      } else {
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
        onTransformEnd({ width: newWidth, height: newHeight });
      }
    },
  };

  if (element.type === "rect") {
    return (
      <Rect
        ref={nodeRef as React.MutableRefObject<Konva.Rect | null>}
        {...commonProps}
        width={element.width}
        height={element.height}
        fill={element.color}
      />
    );
  }

  if (element.type === "text") {
    return (
      <Text
        ref={nodeRef as React.MutableRefObject<Konva.Text | null>}
        {...commonProps}
        text={element.content}
        fontSize={element.fontSize}
        fill={element.color}
        fontFamily="Noto Sans KR"
        width={element.width}
        wrap="word"
        // height is auto in Konva Text when not specified
        onTransform={(e) => {
          // Normalize scale in real-time so text doesn't stretch during drag (FR-038)
          const node = e.target as Konva.Text;
          const newWidth = Math.max(ELEMENT_MIN_SIZE, node.width() * node.scaleX());
          node.scaleX(1);
          node.width(newWidth);
        }}
      />
    );
  }

  if (element.type === "image") {
    return (
      <ImageNode
        element={element}
        commonProps={commonProps}
        nodeRef={nodeRef as React.MutableRefObject<Konva.Image | null>}
      />
    );
  }

  return null;
}

function ImageNode({
  element,
  commonProps,
  nodeRef,
}: {
  element: Extract<CanvasElement, { type: "image" }>;
  commonProps: object;
  nodeRef: React.MutableRefObject<Konva.Image | null>;
}) {
  const imageUrl = getImageUrl(element.imageId);
  const [image] = useImage(imageUrl ?? "");

  return (
    <KonvaImage
      ref={nodeRef}
      {...commonProps}
      image={image}
      width={element.width}
      height={element.height}
    />
  );
}
