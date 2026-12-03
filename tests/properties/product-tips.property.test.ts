import { describe, expect, it } from "vitest";
import { DESKTOP_TIPS } from "../../apps/midnight-wrap/src/core/tips";

// Feature: package-decorator, Desktop tips. The phone gets no tips: it shows no text for a choice.
// **Validates: Package Decorator desktop tips (no spec requirement yet)**

describe("desktop tips", () => {
  it("are 1 to 90 characters", () => {
    for (const tip of DESKTOP_TIPS) {
      expect(tip.length).toBeGreaterThanOrEqual(1);
      expect(tip.length).toBeLessThanOrEqual(90);
    }
  });
});
