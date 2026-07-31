// Parsers for adb's text output. Kept free of electron and node:child_process
// imports so they can be unit tested on their own.

import type { Device } from "../shared/ipc";

export interface MdnsService {
  name: string;
  kind: "pairing" | "connect";
  address: string;
}

// `adb devices -l` prints a header line, then one line per device:
//   R5CT30ABCDE  device  product:x model:Pixel_7 device:panther transport_id:3
export function parseDevices(stdout: string): Device[] {
  const lines = stdout.split(/\r?\n/);
  // The header is not reliably the first line: adb prints "* daemon not
  // running; starting now at tcp:5037" ahead of it when it has to start the
  // server, so find the header instead of skipping a fixed number of lines.
  const header = lines.findIndex((l) => l.trim().startsWith("List of devices attached"));

  const devices: Device[] = [];
  for (const line of lines.slice(header + 1)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const [serial, state] = parts;
    if (serial === "*") continue; // daemon chatter, if the header was missing
    const model = (parts.find((p) => p.startsWith("model:")) || "").slice(6);
    devices.push({ serial, state, model: model.replace(/_/g, " ") });
  }
  return devices;
}

// `adb mdns services` prints:
//   adb-R5CT30ABCDE-Xyz  _adb-tls-connect._tcp  192.168.1.20:37123
export function parseMdnsServices(stdout: string): MdnsService[] {
  const services: MdnsService[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const m = line.match(/^(\S+)\s+.*adb-tls-(pairing|connect).*?(\d{1,3}(?:\.\d{1,3}){3}:\d+)/);
    if (m) services.push({ name: m[1], kind: m[2] as MdnsService["kind"], address: m[3] });
  }
  return services;
}

// `adb -s <serial> shell ip route` prints one line per route; the phone's own
// address on each is the `src` field.
export function parseWifiIp(stdout: string): string | null {
  const m = stdout.match(/src\s+(\d+\.\d+\.\d+\.\d+)/);
  return m ? m[1] : null;
}
