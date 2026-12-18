// 운세 읽어주기: 오늘의 운세 글을 OpenAI 음성 합성으로 여자 목소리 mp3로 만든다.
// 키는 .env.local 의 OPENAI_API_KEY 만 쓰고, 이 파일은 서버에서만 실행된다.
// 글은 클라이언트가 보낸 것이 아니라 서버의 운세(getFortune)에서 가져온다. 같은 사용자+날짜는 저장된 파일을 그대로 쓴다.
const fs = require("fs");
const path = require("path");
const { getFortune } = require("./fortune");

const root = path.join(__dirname, "..");
const OUT_DIR = path.join(root, "public", "tts");
const TIMEOUT_MS = 45000;
const inflight = new Map();

const INSTRUCTIONS =
  "한국어로 말하는 20~30대 여성 목소리. 친한 언니가 아침에 오늘 하루를 다정하게 이야기해 주듯 자연스럽고 따뜻하게. " +
  "낭독하는 느낌이나 기계적인 억양 없이, 일상 대화처럼 숨 쉬는 간격과 높낮이를 살려서. 너무 느리지 않게, 살짝 미소 띤 톤으로.";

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

async function speech(key, model, voice, input) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const body = { model, voice, input, response_format: "mp3" };
    if (/gpt-4o.*tts/.test(model)) body.instructions = INSTRUCTIONS;   // 말투 지시는 gpt-4o 계열만 지원
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`speech ${res.status} ${(await res.text()).slice(0, 200)}`);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

async function tts(users, { id, date }) {
  if (!/^[a-z0-9_-]+$/i.test(id) || !/^\d\d-\d\d$/.test(date)) return { status: 400, body: { error: "bad request" } };
  const file = path.join(OUT_DIR, `${id}_${date}.mp3`);
  const url = `/tts/${id}_${date}.mp3`;
  if (fs.existsSync(file)) return { status: 200, body: { url, source: "saved" } };
  const key = `${id}:${date}`;
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    try {
      const env = readEnvLocal();
      if (!env.OPENAI_API_KEY) return { status: 502, body: { error: "tts failed" } };
      const f = await getFortune(users, id, date);
      const r = f && f.body;
      if (!r || !r.fortune) return { status: 502, body: { error: "tts failed" } };
      const text = `${r.headline || ""}. ${r.fortune}`.replace(/\s+/g, " ").trim();
      const voice = env.OPENAI_TTS_VOICE || "coral";
      let audio;
      try {
        audio = await speech(env.OPENAI_API_KEY, env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts", voice, text);
      } catch (e) {
        console.error("[tts] 1차 실패, tts-1-hd로 재시도:", e.message);
        audio = await speech(env.OPENAI_API_KEY, "tts-1-hd", env.OPENAI_TTS_VOICE || "nova", text);
      }
      fs.mkdirSync(OUT_DIR, { recursive: true });
      fs.writeFileSync(file, audio);
      return { status: 200, body: { url, source: "new" } };
    } catch (e) {
      console.error("[tts]", e.message);   // 자세한 내용은 서버 콘솔에만
      return { status: 502, body: { error: "tts failed" } };
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  return job;
}

module.exports = { tts };
