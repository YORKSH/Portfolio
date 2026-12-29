/**
 * 빌드 후 글꼴 줄이기 (npm run build 마지막에 자동 실행)
 *
 * KoPubWorld바탕체 원본은 굵기마다 약 3MB입니다. 사이트에 실제로 쓰인 글자만 남겨
 * dist/fonts/ 안의 파일을 작은 파일로 바꿉니다. 글을 고치거나 프로젝트를 추가해도
 * 빌드할 때마다 다시 계산하므로 따로 할 일은 없습니다.
 * (개발 서버 `npm run dev`에서는 원본 글꼴을 그대로 씁니다.)
 */
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import subsetFont from 'subset-font';

const DIST = 'dist';
const FONT_DIR = path.join(DIST, 'fonts', 'kopubworld-batang');

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

const decodeEntities = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));

// 1) 사이트에 쓰인 글자 모으기 (HTML 본문·속성, 스크립트·스타일의 문자열 포함)
const chars = new Set();
const addRange = (from, to) => {
  for (let c = from; c <= to; c++) chars.add(String.fromCodePoint(c));
};
addRange(0x20, 0x7e); // 영문·숫자·기본 기호
addRange(0xa0, 0xff); // 라틴 확장 기호 (© · « » 등)
addRange(0x2010, 0x2027); // ‐ – — ‘ ’ “ ” … 등
addRange(0x2190, 0x2193); // ← ↑ → ↓

const pages = [];
for await (const file of walk(DIST)) {
  if (!/\.(html|js|css)$/.test(file)) continue;
  const text = await readFile(file, 'utf8');
  if (file.endsWith('.html')) pages.push({ file, text });
  for (const ch of decodeEntities(text)) {
    if (ch.codePointAt(0) >= 0x20) chars.add(ch);
  }
}
const text = [...chars].sort().join('');
const version = createHash('sha256').update(text).digest('hex').slice(0, 10);

// 2) 굵기별로 줄이기
let fonts;
try {
  fonts = (await readdir(FONT_DIR)).filter((f) => f.endsWith('.woff2'));
} catch {
  console.warn(`[fonts] ${FONT_DIR} 폴더가 없어 글꼴 줄이기를 건너뜁니다.`);
  process.exit(0);
}

let before = 0;
let after = 0;
for (const name of fonts) {
  const file = path.join(FONT_DIR, name);
  const original = await readFile(file);
  const subset = await subsetFont(original, text, { targetFormat: 'woff2' });
  await writeFile(file, subset);
  before += original.length;
  after += subset.length;
  console.log(`[fonts] ${name}: ${(original.length / 1024).toFixed(0)}KB → ${(subset.length / 1024).toFixed(0)}KB`);
}

// 3) 글자 구성이 바뀌면 브라우저가 새 파일을 받도록 주소에 버전 붙이기
for (const { file, text: html } of pages) {
  const next = html.replace(/(\/fonts\/kopubworld-batang\/[\w-]+\.woff2)(?:\?v=\w+)?/g, `$1?v=${version}`);
  if (next !== html) await writeFile(file, next);
}

console.log(
  `[fonts] 글자 ${chars.size}자 · 합계 ${(before / 1024 / 1024).toFixed(1)}MB → ${(after / 1024).toFixed(0)}KB`,
);
