import { describe, it, expect } from "vitest";
import { calcPollDelay } from "./polling";

describe("calcPollDelay", () => {
  it("nextPollAfterMs=5000 should return 3750-6250 range (±25%)", () => {
    for (let i = 0; i < 100; i++) {
      const delay = calcPollDelay(5000);
      expect(delay).toBeGreaterThanOrEqual(3750); // 5000 × 0.75
      expect(delay).toBeLessThanOrEqual(6250);    // 5000 × 1.25
    }
  });

  it("retryAfterMs=10000 should use max value over nextPollAfterMs=5000", () => {
    for (let i = 0; i < 100; i++) {
      const delay = calcPollDelay(5000, 10000);
      expect(delay).toBeGreaterThanOrEqual(7500);  // 10000 × 0.75
      expect(delay).toBeLessThanOrEqual(12500);    // 10000 × 1.25
    }
  });

  it("nextPollAfterMs=0 should use fallback 5000ms", () => {
    for (let i = 0; i < 100; i++) {
      const delay = calcPollDelay(0);
      expect(delay).toBeGreaterThanOrEqual(3750);
      expect(delay).toBeLessThanOrEqual(6250);
    }
  });

  it("should return different values on repeated calls (jitter)", () => {
    const values = new Set(
      Array.from({ length: 50 }, () => calcPollDelay(5000))
    );
    expect(values.size).toBeGreaterThan(1);
  });

  it("retryAfterMs=0 should not affect base from nextPollAfterMs", () => {
    for (let i = 0; i < 100; i++) {
      const delay = calcPollDelay(5000, 0);
      expect(delay).toBeGreaterThanOrEqual(3750);
      expect(delay).toBeLessThanOrEqual(6250);
    }
  });
});
