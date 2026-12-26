import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(desktopDir, "..");
const buildDir = path.join(desktopDir, "build");
const srcImage = path.join(repoRoot, "frontend", "public", "ba", "arona-logo.jpg");

fs.mkdirSync(buildDir, { recursive: true });

function findBrowserExecutable() {
  const candidates = [
    process.env.NEXT_UI_BROWSER,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

function packPngsIntoIco(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  let offset = headerSize + dirEntrySize * entries.length;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  const dataChunks = [];
  for (const { size, png } of entries) {
    const entry = Buffer.alloc(dirEntrySize);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    dirEntries.push(entry);
    dataChunks.push(png);
  }
  return Buffer.concat([header, ...dirEntries, ...dataChunks]);
}

const imageBase64 = fs.readFileSync(srcImage).toString("base64");
const dataUrl = `data:image/jpeg;base64,${imageBase64}`;
const sizes = [16, 32, 48, 64, 128, 256];

const executablePath = findBrowserExecutable();
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
});

try {
  const page = await browser.newPage();
  const base64BySize = await page.evaluate(
    async ({ url, dims }) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const out = {};
      for (const size of dims) {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        // Rounded BA square emblem with subtle cyan frame
        const r = Math.max(2, Math.round(size * 0.18));
        ctx.beginPath();
        ctx.moveTo(r, 0);
        ctx.lineTo(size - r, 0);
        ctx.quadraticCurveTo(size, 0, size, r);
        ctx.lineTo(size, size - r);
        ctx.quadraticCurveTo(size, size, size - r, size);
        ctx.lineTo(r, size);
        ctx.quadraticCurveTo(0, size, 0, size - r);
        ctx.lineTo(0, r);
        ctx.quadraticCurveTo(0, 0, r, 0);
        ctx.closePath();
        ctx.clip();

        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

        // Crisp BA sky-cyan border
        const bw = Math.max(1, Math.round(size * 0.045));
        ctx.strokeStyle = "#72DAFF";
        ctx.lineWidth = bw * 2;
        ctx.stroke();

        out[size] = canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
      }
      return out;
    },
    { url: dataUrl, dims: sizes },
  );

  const entries = sizes.map((size) => ({
    size,
    png: Buffer.from(base64BySize[size], "base64"),
  }));

  fs.writeFileSync(path.join(buildDir, "icon.png"), entries.find((e) => e.size === 256).png);
  fs.writeFileSync(path.join(buildDir, "icon.ico"), packPngsIntoIco(entries));
  console.log("[desktop] Generated build/icon.ico (16..256px) and build/icon.png");
} finally {
  await browser.close();
}
