// 재주조: 사용자가 찍은 천체 PNG를 OpenAI 이미지 편집으로 '원하는 스타일'로 다시 그린다.
// 키는 .env.local 의 OPENAI_API_KEY 만 쓰고, 이 파일은 서버에서만 실행된다.
const fs = require("fs");
const path = require("path");
const Saju = require("../public/lib/saju.js");

const root = path.join(__dirname, "..");
const OUT_DIR = path.join(root, "public", "recast");
const REF_DIR = path.join(root, "public", "style-refs");
const TIMEOUT_MS = 60000;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const DEFAULT_MODEL = "gpt-image-2.6-sunburst";   // 공식 문서: 편집 정밀도가 중요한 작업용 최신 모델

const COLOR_NAME = {
  steel: "periwinkle blue",
  intuit: "orchid pink and violet",
  gold: "honey gold",
  low: "sage mint green",
};

function readEnvLocal() {
  const out = {};
  try {
    for (const line of fs.readFileSync(path.join(root, ".env.local"), "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    // 키 없음
  }
  // 배포(Railway 등)에서는 .env.local 이 없으므로 호스팅의 환경 변수에서 읽는다
  for (const k of Object.keys(process.env)) if (/^OPENAI_/.test(k) && !out[k]) out[k] = process.env[k];
  return out;
}

function buildPrompt(A) {
  const order = Saju.TYPES.slice().sort((a, b) => A.ratios[b] - A.ratios[a]);
  const main = COLOR_NAME[order[0]];
  const second = A.ratios[order[1]] >= 0.15 ? COLOR_NAME[order[1]] : null;
  return [
    "Image 1 is the composition. Images 2 and 3 are style references only.",
    "Repaint image 1 in the exact visual style of images 2 and 3: cobalt blue base with glowing coral and peach-pink light, heavy dreamy blur where shapes melt into each other, round bokeh light orbs and tiny sparkling particles, grainy analog film texture, slightly overexposed.",
    "Keep the composition of image 1: the glowing core and the orbit around it stay in the same positions.",
    "Do not copy any subjects or shapes from images 2 and 3, such as faces or hands. Only their colors, blur, light and texture.",
    `Main color accent: ${main}.` + (second ? ` Secondary accent: ${second}.` : ""),
    "No text, no people, no extra objects.",
  ].join("\n");
}

const inflight = new Map();

async function recast(users, { id, date, image }) {
  const user = users.users.find((u) => u.id === id);
  if (!user) return { status: 404, body: { error: "unknown user" } };
  if (!user.nights.some((n) => n.date === date)) return { status: 404, body: { error: "unknown date" } };

  const name = `${id}_${date}.png`;
  const file = path.join(OUT_DIR, name);
  const url = `/recast/${name}`;
  if (fs.existsSync(file)) return { status: 200, body: { url, source: "saved" } };   // 같은 사용자 + 날짜는 API를 다시 부르지 않는다

  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(image || "");
  if (!m) return { status: 400, body: { error: "image must be a PNG data URL" } };
  const capture = Buffer.from(m[1], "base64");
  if (capture.length > MAX_IMAGE_BYTES) return { status: 413, body: { error: "image too large" } };

  if (inflight.has(name)) return inflight.get(name);
  const job = (async () => {
    const env = readEnvLocal();
    if (!env.OPENAI_API_KEY) return { status: 503, body: { error: "no OPENAI_API_KEY in .env.local" } };
    const A = Saju.analyse(user, date);   // 비율은 서버가 같은 계산으로 다시 구한다
    const form = new FormData();
    form.append("model", env.OPENAI_IMAGE_MODEL || DEFAULT_MODEL);
    form.append("prompt", buildPrompt(A));
    form.append("size", "1536x1024");
    form.append("quality", env.OPENAI_IMAGE_QUALITY || "medium");
    form.append("n", "1");
    // 순서가 중요하다: 1번 = 천체(구도), 2·3번 = 스타일 참고
    form.append("image[]", new Blob([capture], { type: "image/png" }), "capture.png");
    for (const f of ["style-ref-1.png", "style-ref-2.png"]) {
      form.append("image[]", new Blob([fs.readFileSync(path.join(REF_DIR, f))], { type: "image/png" }), f);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
        body: form,
      });
      if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const data = await res.json();
      const b64 = data && data.data && data.data[0] && data.data[0].b64_json;
      if (!b64) throw new Error("응답에 이미지가 없음");
      fs.mkdirSync(OUT_DIR, { recursive: true });
      fs.writeFileSync(file, Buffer.from(b64, "base64"));
      console.log(`[recast] ${name} 저장 (${env.OPENAI_IMAGE_MODEL || DEFAULT_MODEL})`);
      return { status: 200, body: { url, source: "openai" } };
    } catch (error) {
      console.warn(`[recast] ${name} 실패:`, error.name === "AbortError" ? "60초 시간 초과" : error.message);
      return { status: 502, body: { error: "recast failed" } };   // 상세 오류는 서버 콘솔에만
    } finally {
      clearTimeout(timer);
    }
  })();
  inflight.set(name, job);
  try {
    return await job;
  } finally {
    inflight.delete(name);
  }
}

module.exports = { recast, buildPrompt };
