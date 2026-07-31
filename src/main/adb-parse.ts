// Parsers for adb's text output. Kept free of electron and node:child_process
// imports so they can be unit tested on their own.

import { isNetworkSerial, type Device } from "../shared/ipc";

export interface MdnsService {
  name: string;
  kind: "pairing" | "connect";
  address: string;
}

// One line of `adb devices -l`, before transports of the same phone are merged.
export interface RawDevice {
  serial: string;
  state: string;
  model: string;
}

// adb failures are reported with the command line that produced them, and for
// `adb pair` that line contains the pairing password. The log panel is visible
// on screen and gets pasted into bug reports, so the secret is masked out of
// both the echoed command and anything adb printed.
export function redactSecret(text: string, secret?: string): string {
  return secret ? text.split(secret).join("******") : text;
}

// `adb devices -l` prints a header line, then one line per device:
//   R5CT30ABCDE  device  product:x model:Pixel_7 device:panther transport_id:3
export function parseDevices(stdout: string): RawDevice[] {
  const lines = stdout.split(/\r?\n/);
  // The header is not reliably the first line: adb prints "* daemon not
  // running; starting now at tcp:5037" ahead of it when it has to start the
  // server, so find the header instead of skipping a fixed number of lines.
  const header = lines.findIndex((l) => l.trim().startsWith("List of devices attached"));

  const devices: RawDevice[] = [];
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

// Collapses the rows that are the same physical phone reached over different
// transports. `ids[i]` is the hardware serial behind `raw[i]`, or null when it
// could not be read (unauthorized, offline, no shell); those stay separate,
// since guessing would merge two genuinely different phones.
export function mergeDevices(raw: RawDevice[], ids: (string | null)[]): Device[] {
  const groups = new Map<string, RawDevice[]>();
  raw.forEach((device, i) => {
    const id = ids[i];
    const key = id ? `hw:${id}` : `transport:${device.serial}`;
    const group = groups.get(key);
    if (group) group.push(device);
    else groups.set(key, [device]);
  });

  return [...groups.values()].map((group) => ({
    serial: (group.find((d) => !isNetworkSerial(d.serial)) ?? group[0]).serial,
    serials: group.map((d) => d.serial),
    // One transport being usable is enough; a stale one alongside it shouldn't
    // make the phone look unusable.
    state: group.find((d) => d.state === "device")?.state ?? group[0].state,
    model: group.find((d) => d.model)?.model ?? "",
  }));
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
