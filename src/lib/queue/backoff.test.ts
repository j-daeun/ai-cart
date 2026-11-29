import { describe, it, expect } from "vitest";
import { calcBackoffDelay } from "./backoff";

describe("calcBackoffDelay", () => {
  it("attempt=0 should return approximately 2000ms ±20%", () => {
    for (let i = 0; i < 100; i++) {
      const delay = calcBackoffDelay(0);
      expect(delay).toBeGreaterThanOrEqual(1600); // 2000 × 0.80
      expect(delay).toBeLessThanOrEqual(2400);    // 2000 × 1.20
    }
  });

  it("attempt=1 should return approximately 4000ms ±20%", () => {
    for (let i = 0; i < 100; i++) {
      const delay = calcBackoffDelay(1);
      expect(delay).toBeGreaterThanOrEqual(3200); // 4000 × 0.80
      expect(delay).toBeLessThanOrEqual(4800);    // 4000 × 1.20
    }
  });

  it("attempt=10 base capped at 30000ms; with ±20% jitter total ≤ 36000ms", () => {
    // max base = 30000ms; jitter ±20% → total range: 24000 ~ 36000ms
    for (let i = 0; i < 100; i++) {
      const delay = calcBackoffDelay(10);
      expect(delay).toBeLessThanOrEqual(36000); // 30000 × 1.20
      expect(delay).toBeGreaterThanOrEqual(24000); // 30000 × 0.80
    }
  });

  it("should return positive values", () => {
    for (let i = 0; i < 20; i++) {
      expect(calcBackoffDelay(i)).toBeGreaterThan(0);
    }
  });

  it("should return different values on repeated calls (jitter)", () => {
    const values = new Set(
      Array.from({ length: 50 }, () => calcBackoffDelay(0))
    );
    expect(values.size).toBeGreaterThan(1);
  });
});
