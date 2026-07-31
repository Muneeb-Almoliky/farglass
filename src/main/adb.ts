import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import type { Device } from "../shared/ipc";
import { parseDevices, parseMdnsServices, parseWifiIp, type MdnsService } from "./adb-parse";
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

  constructor() {
    this.bin = resolveAdbPath();
  }

  run(args: string[], { timeout = 15000 }: { timeout?: number } = {}): Promise<RunResult> {
    return new Promise((resolve, reject) => {
      execFile(this.bin, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err && (err as NodeJS.ErrnoException).code === "ENOENT") {
          reject(new Error("adb not found. Run `npm run setup` first."));
        } else if (err) {
          reject(new Error(`adb ${args.join(" ")}: ${stderr.trim() || err.message}`));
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

  async devices(): Promise<Device[]> {
    const { stdout } = await this.run(["devices", "-l"]);
    return parseDevices(stdout);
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
    const { stdout } = await this.run(["pair", hostPort, code], { timeout: 20000 });
    if (!/successfully paired/i.test(stdout)) throw new Error(stdout.trim() || "pairing failed");
    return stdout.trim();
  }
}
