// Downloads the two binary dependencies this tool needs:
//   1. scrcpy-server (runs on the phone, does capture + input injection), from
//      the official Genymobile GitHub release, pinned by version and SHA-256.
//   2. Android platform-tools (adb), from Google's repository.
// Both land in ./vendor which is gitignored.

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = path.join(ROOT, "vendor");

// scrcpy 4.0 changed the video-stream handshake; this client speaks the 3.x protocol.
const SCRCPY_VERSION = "3.3.4";
const SCRCPY_SHA256 = "8588238c9a5a00aa542906b6ec7e6d5541d9ffb9b5d0f6e1bc0e365e2303079e";
const SCRCPY_URL = `https://github.com/Genymobile/scrcpy/releases/download/v${SCRCPY_VERSION}/scrcpy-server-v${SCRCPY_VERSION}`;

const PT_PLATFORM = { win32: "windows", darwin: "darwin", linux: "linux" }[os.platform()];
const PT_URL = `https://dl.google.com/android/repository/platform-tools-latest-${PT_PLATFORM}.zip`;

const force = process.argv.includes("--force");

async function download(url, label) {
  console.log(`Downloading ${label}\n  ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  console.log(`  ${(buf.length / 1024 / 1024).toFixed(1)} MB`);
  return buf;
}

function extractZip(zipPath, destDir) {
  if (os.platform() === "win32") {
    const r = spawnSync("powershell.exe", [
      "-NoProfile", "-Command",
      `Expand-Archive -Force -LiteralPath "${zipPath}" -DestinationPath "${destDir}"`,
    ], { stdio: "inherit" });
    if (r.status !== 0) throw new Error("Expand-Archive failed");
  } else {
    const r = spawnSync("unzip", ["-oq", zipPath, "-d", destDir], { stdio: "inherit" });
    if (r.status !== 0) throw new Error("unzip failed");
  }
}

async function setupScrcpyServer() {
  const dest = path.join(VENDOR, "scrcpy-server.jar");
  if (fs.existsSync(dest) && !force) {
    console.log("scrcpy-server already present, skipping (use --force to redownload)");
    return;
  }
  const buf = await download(SCRCPY_URL, `scrcpy-server v${SCRCPY_VERSION}`);
  const sha = createHash("sha256").update(buf).digest("hex");
  if (sha !== SCRCPY_SHA256) {
    throw new Error(`scrcpy-server SHA-256 mismatch!\n  expected ${SCRCPY_SHA256}\n  got      ${sha}`);
  }
  fs.writeFileSync(dest, buf);
  console.log("  SHA-256 verified");
}

async function setupPlatformTools() {
  const adbName = os.platform() === "win32" ? "adb.exe" : "adb";
  const dest = path.join(VENDOR, "platform-tools", adbName);
  if (fs.existsSync(dest) && !force) {
    console.log("platform-tools (adb) already present, skipping");
    return;
  }
  if (!PT_PLATFORM) throw new Error(`Unsupported platform: ${os.platform()}`);
  const buf = await download(PT_URL, "Android platform-tools (adb)");
  const zipPath = path.join(VENDOR, "platform-tools.zip");
  fs.writeFileSync(zipPath, buf);
  extractZip(zipPath, VENDOR); // zip contains a top-level platform-tools/ dir
  fs.rmSync(zipPath);
  if (!fs.existsSync(dest)) throw new Error("adb not found after extraction");
  console.log("  extracted");
}

fs.mkdirSync(VENDOR, { recursive: true });
try {
  await setupScrcpyServer();
  await setupPlatformTools();
  console.log("\nSetup complete. Run: npm run dev");
} catch (err) {
  console.error(`\nSetup failed: ${err.message}`);
  process.exit(1);
}
