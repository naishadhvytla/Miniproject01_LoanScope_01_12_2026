import { describe, expect, it } from "vitest";
import { describeUserAgent, maskIp } from "./user-agent";

describe("describeUserAgent", () => {
  it("labels common browsers", () => {
    expect(describeUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(describeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari on iOS");
    expect(describeUserAgent(null)).toBe("Unknown device");
  });
});

describe("maskIp", () => {
  it("hides the host part", () => {
    expect(maskIp("103.21.58.9")).toBe("103.21.x.x");
    expect(maskIp("2401:4900:1c3a::1")).toBe("2401:4900:…");
  });
});
