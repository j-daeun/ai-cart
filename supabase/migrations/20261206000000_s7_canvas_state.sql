-- S7: Canvas editor — persist canvas state JSON alongside the rendered PNG
-- canvas_state stores { elements, canvasHeight, imageSrcs } as JSONB (nullable)
ALTER TABLE products ADD COLUMN canvas_state JSONB;
