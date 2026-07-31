import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import type { Device } from "../shared/ipc";
import {
  mergeDevices, parseDevices, parseMdnsServices, parseWifiIp, redactSecret, type MdnsService,
} from "./adb-parse";
import { vendorPath } from "./paths";

export type { MdnsService };

function resolveAdbPath(): string {
  const name = os.platform() === "win32" ? "adb.exe" : "adb";
  const vendored = vendorPath("platform-tools", name);
  if (existsSync(vendored)) return vendored;
  return "adb"; // fall back to PATH; callers surface the error if missing
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface RunResult {
  stdout: string;
  stderr: string;
}

export class Adb {
  readonly bin: string;
  // adb serial -> the phone's hardware serial. A transport's hardware serial
  // never changes, so this is read once per transport rather than every poll.
  private readonly hardwareIds = new Map<string, string>();

  constructor() {
    this.bin = resolveAdbPath();
  }

  // `secret` is an argument that must not reach the log; see redactSecret.
  run(
    args: string[],
    { timeout = 15000, secret }: { timeout?: number; secret?: string } = {},
  ): Promise<RunResult> {
    return new Promise((resolve, reject) => {
      execFile(this.bin, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err && (err as NodeJS.ErrnoException).code === "ENOENT") {
          reject(new Error("adb not found. Run `npm run setup` first."));
        } else if (err) {
          const detail = `adb ${args.join(" ")}: ${stderr.trim() || err.message}`;
          reject(new Error(redactSecret(detail, secret)));
        } else {
          resolve({ stdout, stderr });
        }
      });
    });
  }

  // Long-running adb shell command; returns the ChildProcess.
  shellSpawn(serial: string, shellArgs: string[]): ChildProcess {
    return spawn(this.bin, ["-s", serial, "shell", ...shellArgs]);
  }

  // The hardware serial behind one transport, or null if it can't be asked
  // (unauthorized, offline, no shell). Callers treat null as "don't merge".
  private async hardwareId(serial: string): Promise<string | null> {
    const cached = this.hardwareIds.get(serial);
    if (cached) return cached;
    try {
      const { stdout } = await this.run(
        ["-s", serial, "shell", "getprop", "ro.serialno"],
        { timeout: 5000 },
      );
      const id = stdout.trim();
      if (!id) return null;
      this.hardwareIds.set(serial, id);
      return id;
    } catch {
      return null;
    }
  }

  async devices(): Promise<Device[]> {
    const { stdout } = await this.run(["devices", "-l"]);
    const raw = parseDevices(stdout);

    for (const key of this.hardwareIds.keys()) {
      if (!raw.some((d) => d.serial === key)) this.hardwareIds.delete(key);
    }

    const ids = await Promise.all(
      raw.map((d) => (d.state === "device" ? this.hardwareId(d.serial) : null)),
    );
    return mergeDevices(raw, ids);
  }

  async push(serial: string, local: string, remote: string): Promise<void> {
    await this.run(["-s", serial, "push", local, remote], { timeout: 30000 });
  }

  // Forward a local TCP port to a socket on the device; adb picks a free port
  // (`tcp:0`) and prints it.
  async forward(serial: string, deviceSocket: string): Promise<number> {
    const { stdout } = await this.run(["-s", serial, "forward", "tcp:0", deviceSocket]);
    const port = Number.parseInt(stdout.trim(), 10);
    if (!Number.isInteger(port) || port <= 0) {
      throw new Error(`adb forward returned no port: ${stdout.trim() || "(empty)"}`);
    }
    return port;
  }

  async forwardRemove(serial: string, localPort: number): Promise<void> {
    await this.run(["-s", serial, "forward", "--remove", `tcp:${localPort}`]).catch(() => {});
  }

  // Switch a USB device to TCP mode and connect to it over Wi-Fi.
  async connectWifi(serial: string): Promise<string> {
    const { stdout } = await this.run(["-s", serial, "shell", "ip", "route"]);
    const ip = parseWifiIp(stdout);
    if (!ip) throw new Error("Could not determine the phone's Wi-Fi IP (is Wi-Fi on?)");
    await this.run(["-s", serial, "tcpip", "5555"]);
    await sleep(2000); // adbd restarts in TCP mode
    const { stdout: out } = await this.run(["connect", `${ip}:5555`], { timeout: 10000 });
    if (/failed|unable/i.test(out)) throw new Error(out.trim());
    return `${ip}:5555`;
  }

  async connect(hostPort: string): Promise<string> {
    const { stdout } = await this.run(["connect", hostPort], { timeout: 10000 });
    if (/failed|unable/i.test(stdout)) throw new Error(stdout.trim());
    return stdout.trim();
  }

  // Forgets a Wi-Fi device. Unlike USB devices (which vanish on unplug), a
  // `connect`-ed network device stays in adb's list, including once it goes
  // offline, until explicitly disconnected.
  async disconnect(hostPort: string): Promise<void> {
    await this.run(["disconnect", hostPort]);
  }

  // Wireless-debugging services advertised on the local network. Pairing
  // targets show up as _adb-tls-pairing, connectable devices as
  // _adb-tls-connect.
  async mdnsServices(): Promise<MdnsService[]> {
    const { stdout } = await this.run(["mdns", "services"]);
    return parseMdnsServices(stdout);
  }

  async pair(hostPort: string, code: string): Promise<string> {
    const { stdout } = await this.run(["pair", hostPort, code], { timeout: 20000, secret: code });
    if (!/successfully paired/i.test(stdout)) {
      throw new Error(redactSecret(stdout.trim(), code) || "pairing failed");
    }
    return redactSecret(stdout.trim(), code);
  }
}
