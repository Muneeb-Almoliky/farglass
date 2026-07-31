import { describe, expect, it } from "vitest";
import { parseDevices, parseMdnsServices, parseWifiIp } from "./adb-parse";

describe("parseDevices", () => {
  it("reads serial, state and model", () => {
    const out = [
      "List of devices attached",
      "R5CT30ABCDE            device product:panther model:Pixel_7 device:panther transport_id:3",
      "",
    ].join("\n");
    expect(parseDevices(out)).toEqual([
      { serial: "R5CT30ABCDE", state: "device", model: "Pixel 7" },
    ]);
  });

  it("keeps devices that have no model field", () => {
    const out = "List of devices attached\nR5CT30ABCDE\tunauthorized\n";
    expect(parseDevices(out)).toEqual([
      { serial: "R5CT30ABCDE", state: "unauthorized", model: "" },
    ]);
  });

  it("handles network devices and CRLF line endings", () => {
    const out =
      "List of devices attached\r\n192.168.1.20:5555      device product:x model:Pixel_7 device:panther\r\n";
    expect(parseDevices(out)).toEqual([
      { serial: "192.168.1.20:5555", state: "device", model: "Pixel 7" },
    ]);
  });

  it("ignores daemon chatter and blank lines", () => {
    const out = [
      "* daemon not running; starting now at tcp:5037",
      "* daemon started successfully",
      "List of devices attached",
      "",
      "R5CT30ABCDE            device model:Pixel_7",
    ].join("\n");
    expect(parseDevices(out).map((d) => d.serial)).toEqual(["R5CT30ABCDE"]);
  });

  it("returns nothing when no device is attached", () => {
    expect(parseDevices("List of devices attached\n\n")).toEqual([]);
  });
});

describe("parseMdnsServices", () => {
  it("classifies pairing and connect services", () => {
    const out = [
      "adb-R5CT30ABCDE-pairing\t_adb-tls-pairing._tcp.\t192.168.1.20:37123",
      "adb-R5CT30ABCDE-connect\t_adb-tls-connect._tcp.\t192.168.1.20:44311",
    ].join("\n");
    expect(parseMdnsServices(out)).toEqual([
      { name: "adb-R5CT30ABCDE-pairing", kind: "pairing", address: "192.168.1.20:37123" },
      { name: "adb-R5CT30ABCDE-connect", kind: "connect", address: "192.168.1.20:44311" },
    ]);
  });

  it("skips lines with no address", () => {
    expect(parseMdnsServices("List of discovered mdns services\n")).toEqual([]);
  });
});

describe("parseWifiIp", () => {
  it("pulls the src address out of an ip route table", () => {
    const out = [
      "192.168.1.0/24 dev wlan0 proto kernel scope link src 192.168.1.42",
      "10.0.0.0/8 dev rmnet0 scope link src 10.1.2.3",
    ].join("\n");
    expect(parseWifiIp(out)).toBe("192.168.1.42");
  });

  it("returns null when there is no route", () => {
    expect(parseWifiIp("")).toBeNull();
  });
});
