import fs from 'node:fs';
import path from 'node:path';

const srcDir = path.resolve(process.cwd(), 'node_modules', 'onnxruntime-web', 'dist');
const outDir = path.resolve(process.cwd(), 'public', 'ort');

if (!fs.existsSync(srcDir)) {
  console.warn('[copy-ort-assets] onnxruntime-web/dist not found yet, skipping.');
  process.exit(0);
}

fs.mkdirSync(outDir, { recursive: true });
let copied = 0;
for (const entry of fs.readdirSync(srcDir)) {
  if (entry.endsWith('.wasm') || (entry.startsWith('ort-wasm') && entry.endsWith('.mjs'))) {
    fs.copyFileSync(path.join(srcDir, entry), path.join(outDir, entry));
    copied++;
  }
}
console.log(`[copy-ort-assets] Copied ${copied} ONNX Runtime assets into public/ort/`);
