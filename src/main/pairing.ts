// Wireless-debugging QR pairing (Android 11+).
//
// The phone scans a QR containing a service name and password, then starts
// advertising an _adb-tls-pairing._tcp service. We discover it two ways at
// once and pair with whichever answers first:
//
//   - our own mDNS listener (bonjour-service). The response's source address
//     is authoritative. `adb mdns services` on multi-adapter Windows hosts
//     (WSL, Hyper-V, VPNs) sometimes resolves services to the wrong interface.
//   - polling `adb mdns services` as a fallback, in case the UDP socket is
//     firewalled.
//
// A failed attempt (stale service, wrong interface, other phone) does not end
// the session; we keep scanning until timeout or cancel.

import { EventEmitter } from "node:events";
import { Bonjour } from "bonjour-service";
import type { Adb } from "./adb";
import type { PairEvent } from "../shared/ipc";

// bonjour-service exports these as runtime classes; derive the instance/return
// types from them rather than importing type aliases that don't exist.
type BonjourInstance = InstanceType<typeof Bonjour>;
type BonjourBrowser = ReturnType<BonjourInstance["find"]>;
type BonjourService = BonjourBrowser["services"][number];

const PAIRING_TYPE = "adb-tls-pairing";
const CONNECT_TYPE = "adb-tls-connect";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const isIpv4 = (a: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(a);

// The subset of an mDNS service record we consume, satisfied both by
// bonjour-service's Service and by records we build from `adb mdns services`.
interface DiscoveredService {
  port: number;
  addresses?: string[];
  referer?: { address?: string };
}

// Source address first, then any IPv4 the service resolved to.
function candidateAddresses(service: DiscoveredService): string[] {
  const out: string[] = [];
  const referer = service.referer?.address;
  if (referer && isIpv4(referer)) out.push(referer);
  for (const a of service.addresses || []) {
    if (isIpv4(a) && !out.includes(a)) out.push(a);
  }
  return out;
}

interface QrPairingOptions {
  password: string;
  timeoutMs?: number;
}

export interface QrPairing {
  on(event: "status", listener: (ev: PairEvent) => void): this;
  emit(event: "status", ev: PairEvent): boolean;
}

export class QrPairing extends EventEmitter {
  private readonly adb: Adb;
  private readonly password: string;
  private readonly timeoutMs: number;
  private cancelled = false;
  private done = false;
  private busy = false;
  private readonly attempted = new Set<string>();
  private bonjour: BonjourInstance | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private deadline: NodeJS.Timeout | null = null;

  constructor(adb: Adb, { password, timeoutMs = 120000 }: QrPairingOptions) {
    super();
    this.adb = adb;
    this.password = password;
    this.timeoutMs = timeoutMs;
  }

  start(): void {
    this.deadline = setTimeout(() => {
      if (!this.done) this.status({ type: "timeout" });
      this.cancel();
    }, this.timeoutMs);

    try {
      this.bonjour = new Bonjour();
      this.bonjour
        .find({ type: PAIRING_TYPE, protocol: "tcp" })
        .on("up", (svc: BonjourService) => this.tryPair(svc));
    } catch (err) {
      this.status({ type: "log", message: `mDNS listener unavailable (${message(err)}), using adb discovery only` });
    }

    this.pollTimer = setInterval(async () => {
      const services = await this.adb.mdnsServices().catch(() => []);
      for (const svc of services.filter((s) => s.kind === "pairing")) {
        const [ip, port] = svc.address.split(":");
        this.tryPair({ port: Number(port), addresses: [ip] });
      }
    }, 2000);
  }

  private async tryPair(service: DiscoveredService): Promise<void> {
    if (this.busy || this.done || this.cancelled) return;
    const targets = candidateAddresses(service)
      .map((a) => `${a}:${service.port}`)
      .filter((t) => !this.attempted.has(t));
    if (targets.length === 0) return;

    this.busy = true;
    for (const target of targets) {
      this.attempted.add(target);
      this.status({ type: "found", address: target });
      try {
        await this.adb.pair(target, this.password);
        this.done = true;
        this.status({ type: "paired" });
        await this.connect(target.split(":")[0]);
        this.cancel();
        return;
      } catch (err) {
        this.status({ type: "attempt-failed", address: target, error: message(err) });
      }
    }
    this.busy = false;
  }

  // After pairing, the phone advertises _adb-tls-connect; find it (preferring
  // the IP we just paired with) and adb connect.
  private async connect(pairedIp: string): Promise<void> {
    let browser: BonjourBrowser | undefined;
    try {
      browser = this.bonjour?.find({ type: CONNECT_TYPE, protocol: "tcp" });
    } catch { /* fall back to adb discovery */ }

    const failed = new Set<string>();
    const deadline = Date.now() + 25000;
    while (!this.cancelled && Date.now() < deadline) {
      const candidates: string[] = [];
      for (const svc of browser?.services || []) {
        for (const a of candidateAddresses(svc)) candidates.push(`${a}:${svc.port}`);
      }
      for (const s of await this.adb.mdnsServices().catch(() => [])) {
        if (s.kind === "connect") candidates.push(s.address);
      }
      const ordered = [
        ...candidates.filter((c) => c.startsWith(`${pairedIp}:`)),
        ...candidates.filter((c) => !c.startsWith(`${pairedIp}:`)),
      ].filter((c) => !failed.has(c));

      for (const target of ordered) {
        try {
          await this.adb.connect(target);
          this.status({ type: "connected", address: target });
          return;
        } catch {
          failed.add(target);
        }
      }
      await sleep(1000);
    }
    if (!this.cancelled) this.status({ type: "paired-only" });
  }

  private status(ev: PairEvent): void {
    if (!this.cancelled) this.emit("status", ev);
  }

  cancel(): void {
    if (this.cancelled) return;
    this.cancelled = true;
    if (this.deadline) clearTimeout(this.deadline);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.bonjour?.destroy();
    this.bonjour = null;
  }
}
