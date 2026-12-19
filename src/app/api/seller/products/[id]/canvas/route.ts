/**
 * GET  /api/seller/products/{id}/canvas?token=...
 *   → { elements, canvasHeight, imageSrcs } | { empty: true }
 *
 * PATCH /api/seller/products/{id}/canvas
 *   body: { token, state: PersistedCanvasState }
 *   → { ok: true }
 *
 * Stores the canvas editor state (elements + image data URLs) in
 * products.canvas_state JSONB so the editor can be resumed later.
 */

import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { PersistedCanvasState } from "@/lib/canvas-editor/canvasStatePersistence";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── GET ──────────────────────────────────────────────────────────────────────

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: productId } = await params;
  const token = request.nextUrl.searchParams.get("token");

  if (token !== process.env.SELLER_UPLOAD_TOKEN) {
    return NextResponse.json({ code: "unauthorized" }, { status: 403 });
  }

  if (!UUID_REGEX.test(productId)) {
    return NextResponse.json({ code: "invalid_product_id" }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from("products")
    .select("canvas_state")
    .eq("id", productId)
    .single();

  if (error || !data) {
    return NextResponse.json({ code: "product_not_found" }, { status: 404 });
  }

  if (!data.canvas_state) {
    return NextResponse.json({ empty: true });
  }

  return NextResponse.json(data.canvas_state);
}

// ── PATCH ─────────────────────────────────────────────────────────────────────

interface PatchBody {
  token?: string;
  state?: PersistedCanvasState;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: productId } = await params;

  let body: PatchBody;
  try {
    body = (await request.json()) as PatchBody;
  } catch {
    return NextResponse.json({ code: "invalid_request" }, { status: 400 });
  }

  if (body.token !== process.env.SELLER_UPLOAD_TOKEN) {
    return NextResponse.json({ code: "unauthorized" }, { status: 403 });
  }

  if (!UUID_REGEX.test(productId)) {
    return NextResponse.json({ code: "invalid_product_id" }, { status: 400 });
  }

  if (!body.state) {
    return NextResponse.json({ code: "missing_state" }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();

  const { error } = await supabase
    .from("products")
    .update({ canvas_state: body.state })
    .eq("id", productId);

  if (error) {
    return NextResponse.json({ code: "db_error" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
