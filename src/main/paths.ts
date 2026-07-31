import { app } from "electron";
import path from "node:path";

// vendor/ holds adb and scrcpy-server.jar. Both have to be real files on disk
// (adb is executed, the jar is pushed to the phone), so a packaged build ships
// them as extraResources beside the asar rather than inside it. In dev the
// build output lives at out/main, two levels below the project root.
const ROOT = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..", "..");

export const vendorPath = (...parts: string[]): string => path.join(ROOT, "vendor", ...parts);

export const buildAssetPath = (...parts: string[]): string => path.join(ROOT, "build", ...parts);
