import { describe, expect, it } from "vitest";
import { codecStringFromSps } from "./decoder";

// nal_unit_type 7 is the SPS; the three bytes after it are profile_idc,
// constraint flags and level_idc, which is what the codec string is built from.
const sps = (start: number[], profile: number, constraints: number, level: number) =>
  new Uint8Array([...start, 0x67, profile, constraints, level, 0x00, 0x00]);

describe("codecStringFromSps", () => {
  it("reads the SPS after a 4-byte start code", () => {
    expect(codecStringFromSps(sps([0, 0, 0, 1], 0x64, 0x00, 0x1f))).toBe("avc1.64001f");
  });

  it("reads the SPS after a 3-byte start code", () => {
    expect(codecStringFromSps(sps([0, 0, 1], 0x42, 0xe0, 0x28))).toBe("avc1.42e028");
  });

  it("skips a leading AUD/SEI NAL and finds the SPS after it", () => {
    const data = new Uint8Array([
      0, 0, 0, 1, 0x09, 0x10, // access unit delimiter
      0, 0, 0, 1, 0x67, 0x4d, 0x40, 0x33, 0x00, 0x00,
    ]);
    expect(codecStringFromSps(data)).toBe("avc1.4d4033");
  });

  it("pads single-digit bytes to two hex characters", () => {
    expect(codecStringFromSps(sps([0, 0, 0, 1], 0x04, 0x00, 0x09))).toBe("avc1.040009");
  });

  it("falls back to baseline 3.1 when there is no SPS", () => {
    expect(codecStringFromSps(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toBe("avc1.42e01f");
  });

  it("falls back rather than reading past the end of a truncated SPS", () => {
    expect(codecStringFromSps(new Uint8Array([0, 0, 0, 1, 0x67]))).toBe("avc1.42e01f");
  });
});
