// 오늘의 운세: GPT는 '오늘의 메모'를 문장으로 옮기는 역할만 한다.
// 키는 .env.local 의 OPENAI_API_KEY 만 쓴다. 같은 사용자 + 같은 날짜는 캐시에서 같은 결과를 돌려준다.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Saju = require("../public/lib/saju.js");

const root = path.join(__dirname, "..");
const CACHE_FILE = path.join(root, "data", "fortune-cache.json");
const TIMEOUT_MS = 20000;
const PROMPT_VERSION = 2;   // 프롬프트·검사 규칙을 바꾸면 올린다 → 예전 캐시는 다시 만든다
const MAX_TRIES = 3;

function readEnvLocal() {
  const out = {};
  try {
    for (const line of fs.readFileSync(path.join(root, ".env.local"), "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    // 파일이 없으면 키 없음 → 기본 문장
  }
  return out;
}

function readCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
  } catch {
    return {};
  }
}
function writeCache(cache) {
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 1));
}

const SYSTEM = `너는 '수면 사주' 서비스의 문장가다. 아래 '오늘의 메모'를 따뜻한 한국어 운세 문장으로 옮기는 일만 한다. 새 사실이나 해석을 지어내지 않는다.

출력은 JSON 두 칸: headline, wellness_fortune.

[headline]
- 한 줄, 25자 안팎. 유형 이름을 그대로 쓰지 않는다.
- 대표 유형의 분위기를 기본으로 하고, 섞인 유형이 있으면 그 비율만큼 톤을 섞은 '둘 사이의 표현'으로 만든다.
  예) 강철 체력 60% + 방전 주의보 30% → "몸은 버티지만 속도는 조금 늦춰도 되는 날"
- 유형 분위기: 황금 활력 = 차오르고 막힘 없음 / 강철 체력 = 몸이 단단히 버팀 / 번뜩이는 직관 = 생각이 맑고 빠름 / 방전 주의보 = 천천히 채우고 지킴.

[wellness_fortune] 정확히 3문장.
1) 오늘 잘되는 일 (메모의 수면 근거를 한 번 풀어서 언급)
2) 좋은 시간대와 그때 할 일 — 시간대는 '아침', '오전', '점심 무렵', '오후', '해 질 녘', '저녁' 같은 말로만 쓴다. "10시", "2시~4시" 같은 시각 숫자는 절대 쓰지 않는다.
3) "특히 ~를 기대해보세요."로 끝나는 문장

[규칙]
- 숫자는 메모에 있는 숫자만, 메모에 있는 뜻 그대로 쓴다. 비율(%), 날짜, 개수("세 가지" 등)는 숫자로 쓰지 않는다.
- 숫자를 쓸 수 있는 곳: 깊은 수면·렘 수면의 평소 대비 분, 총 수면 시간, 깬 횟수와 그 시각(메모 그대로), 수면 점수. 숫자는 문장 전체에서 두세 개면 충분하다.
- 숫자는 "평소보다 21분 더 긴 깊은 수면"처럼 풀어 쓴다. 메모의 phrase 표현을 그대로 써도 된다.
- 수면 단계 용어는 '깊은 수면'과 '렘 수면'만 쓴다. (얕은 수면, 비렘, 서파 같은 말 금지)
- 의료 진단, 병명, 위험 경고, 불안을 키우는 말은 쓰지 않는다. 덜 잔 날도 다정하게 쉬어 가는 말로 표현한다.
- 이름을 부를 때는 "○○님".`;

const SCHEMA = {
  name: "fortune",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      headline: { type: "string" },
      wellness_fortune: { type: "string" },
    },
    required: ["headline", "wellness_fortune"],
  },
};

// 문장 속 숫자가 전부 메모에 있는지, 금지어가 없는지 확인
function check(result, memo) {
  if (!result || typeof result.headline !== "string" || typeof result.wellness_fortune !== "string") return "형식";
  const allowed = new Set((JSON.stringify(memo).match(/\d+/g) || []).map(Number));
  const text = result.headline + " " + result.wellness_fortune;
  for (const n of text.match(/\d+/g) || []) if (!allowed.has(Number(n))) return `메모에 없는 숫자 ${n}`;
  if (/얕은\s*수면|비\s*렘|서파|불면증|질환|진단|위험/.test(text)) return "금지어";
  // 시각("10시", "오후 2시")은 메모의 깬 시각 표현("새벽 3시경")과 같을 때만 허용
  const wakeClocks = memo.wakes.match(/(새벽|오전|오후|밤) \d+시경/g) || [];
  for (const m of text.match(/(?:(?:새벽|오전|오후|밤|아침|저녁)\s*)?\d+\s*시(?!간)(?:\s*경)?/g) || []) {
    if (!wakeClocks.some((w) => m.replace(/\s/g, "") === w.replace(/\s/g, ""))) return `메모에 없는 시각 '${m}' (시간대는 말로)`;
  }
  if (!/기대해\s*보세요/.test(result.wellness_fortune)) return "마지막 문장";
  return null;
}

async function callOpenAI(key, model, memo, note) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        response_format: { type: "json_schema", json_schema: SCHEMA },
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: "오늘의 메모:\n" + JSON.stringify(memo, null, 1) + (note ? `\n\n(직전 답이 규칙을 어겼다: ${note}. 규칙을 지켜 다시 써라.)` : "") },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    return JSON.parse(data.choices[0].message.content);
  } finally {
    clearTimeout(timer);
  }
}

const inflight = new Map();

async function getFortune(users, id, date) {
  const user = users.users.find((u) => u.id === id);
  if (!user) return { status: 404, body: { error: "unknown user" } };
  if (!user.nights.some((n) => n.date === date)) return { status: 404, body: { error: "unknown date" } };

  const A = Saju.analyse(user, date);
  const memo = Saju.memo(A);
  const key = `${id}:${date}`;
  const memoHash = crypto.createHash("sha1").update(PROMPT_VERSION + JSON.stringify(memo)).digest("hex").slice(0, 12);

  const cache = readCache();
  if (cache[key] && cache[key].memoHash === memoHash) return { status: 200, body: { ...cache[key].result, source: "cache" } };

  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    const env = readEnvLocal();
    if (!env.OPENAI_API_KEY) return { status: 200, body: { ...Saju.fallback(A), reason: "no OPENAI_API_KEY in .env.local" } };
    const model = env.OPENAI_MODEL || "gpt-4o-mini";
    try {
      let result = null;
      let problem = null;
      for (let t = 0; t < MAX_TRIES; t++) {
        result = await callOpenAI(env.OPENAI_API_KEY, model, memo, problem);   // 어긴 규칙을 알려 주고 다시 시킨다
        problem = check(result, memo);
        if (!problem) break;
        console.warn(`[fortune] ${key} 시도 ${t + 1} 규칙 위반(${problem}):`, result && result.headline, "/", result && result.wellness_fortune);
      }
      if (problem) throw new Error("규칙 위반: " + problem);
      const fresh = readCache();
      fresh[key] = { memoHash, model, at: new Date().toISOString(), memo, result };
      writeCache(fresh);
      return { status: 200, body: { ...result, source: "gpt" } };
    } catch (error) {
      console.warn(`[fortune] ${key} → 기본 문장 사용:`, error.message);
      return { status: 200, body: { ...Saju.fallback(A), reason: error.message } };
    }
  })();
  inflight.set(key, job);
  try {
    return await job;
  } finally {
    inflight.delete(key);
  }
}

module.exports = { getFortune, check };
