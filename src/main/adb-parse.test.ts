import { describe, expect, it } from "vitest";
import {
  mergeDevices, parseDevices, parseMdnsServices, parseWifiIp, redactSecret,
} from "./adb-parse";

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

describe("mergeDevices", () => {
  const usb = { serial: "R5CT30ABCDE", state: "device", model: "Pixel 7" };
  const wifi = { serial: "192.168.1.20:5555", state: "device", model: "Pixel 7" };
  const mdns = {
    serial: "adb-R5CT30ABCDE-fGY8pP._adb-tls-connect._tcp",
    state: "device",
    model: "Pixel 7",
  };

  // The case that put the same phone in the list twice: an `adb connect` and
  // adb's own mDNS auto-connect both reaching one device.
  it("merges transports that report the same hardware serial", () => {
    const merged = mergeDevices([wifi, mdns], ["R5CT30ABCDE", "R5CT30ABCDE"]);
    expect(merged).toHaveLength(1);
    expect(merged[0].serials).toEqual([wifi.serial, mdns.serial]);
  });

  it("prefers USB as the transport to run a session over", () => {
    const merged = mergeDevices([wifi, usb], ["R5CT30ABCDE", "R5CT30ABCDE"]);
    expect(merged[0].serial).toBe(usb.serial);
    expect(merged[0].serials).toHaveLength(2);
  });

  it("keeps different phones apart", () => {
    const other = { serial: "192.168.1.21:5555", state: "device", model: "Pixel 8" };
    expect(mergeDevices([wifi, other], ["R5CT30ABCDE", "R5CT99ZZZZZ"])).toHaveLength(2);
  });

  // Merging on a guess would fuse two genuinely different phones, so a device
  // whose hardware serial could not be read stays on its own.
  it("does not merge when the hardware serial is unknown", () => {
    expect(mergeDevices([wifi, mdns], [null, null])).toHaveLength(2);
  });

  it("reports the phone as usable if any transport is", () => {
    const stale = { ...wifi, state: "offline" };
    const merged = mergeDevices([stale, usb], ["R5CT30ABCDE", "R5CT30ABCDE"]);
    expect(merged[0].state).toBe("device");
  });

  it("keeps a model name contributed by any transport", () => {
    const bare = { serial: "192.168.1.20:5555", state: "device", model: "" };
    expect(mergeDevices([bare, usb], ["R5CT30ABCDE", "R5CT30ABCDE"])[0].model).toBe("Pixel 7");
  });
});

describe("redactSecret", () => {
  // adb reports a failure by echoing the command that produced it, so a failed
  // `adb pair` puts the pairing password in the log panel.
  it("masks the pairing password out of an adb error", () => {
    const detail =
      "adb pair 10.220.54.106:36919 866e39523fbc: error: protocol fault (couldn't read status message)";
    const out = redactSecret(detail, "866e39523fbc");
    expect(out).not.toContain("866e39523fbc");
    expect(out).toContain("******");
    expect(out).toContain("10.220.54.106:36919");
  });

  it("masks every occurrence", () => {
    expect(redactSecret("a secret b secret", "secret")).toBe("a ****** b ******");
  });

  it("passes the text through when there is no secret", () => {
    expect(redactSecret("adb devices: no error")).toBe("adb devices: no error");
  });
});
