import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const distDir = path.join(desktopDir, "dist");

fs.mkdirSync(distDir, { recursive: true });

await Promise.all([
  build({
    entryPoints: [path.join(desktopDir, "src", "main.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    external: ["electron"],
    outfile: path.join(distDir, "main.cjs"),
    sourcemap: false,
    minify: true,
  }),
  build({
    entryPoints: [path.join(desktopDir, "src", "preload.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    external: ["electron"],
    outfile: path.join(distDir, "preload.cjs"),
    sourcemap: false,
    minify: true,
  }),
]);

console.log("[desktop] Built dist/main.cjs and dist/preload.cjs");
