import { describe, expect, it } from "vitest";
import { isNetworkSerial } from "./ipc";

describe("isNetworkSerial", () => {
  it("recognises a host:port from adb connect", () => {
    expect(isNetworkSerial("10.44.192.221:5555")).toBe(true);
    expect(isNetworkSerial("192.168.1.20:44625")).toBe(true);
  });

  // The case that was missing: adb lists devices it auto-connected to over
  // mDNS by service name, which has no colon in it.
  it("recognises an mDNS service name", () => {
    expect(isNetworkSerial("adb-LTMBS33LT002798-fGY8pP._adb-tls-connect._tcp")).toBe(true);
    expect(isNetworkSerial("adb-R5CT30ABCDE-Xyz._adb-tls-connect")).toBe(true);
  });

  it("does not treat a USB hardware serial as a network device", () => {
    expect(isNetworkSerial("R5CT30ABCDE")).toBe(false);
    expect(isNetworkSerial("LTMBS33LT002798")).toBe(false);
    expect(isNetworkSerial("emulator5554")).toBe(false);
  });
});
