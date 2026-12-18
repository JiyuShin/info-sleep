// 오늘의 운세: GPT는 '오늘의 메모'를 문장으로 옮기는 역할만 한다.
// 키는 .env.local 의 OPENAI_API_KEY 만 쓴다. 같은 사용자 + 같은 날짜는 캐시에서 같은 결과를 돌려준다.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Saju = require("../public/lib/saju.js");

const root = path.join(__dirname, "..");
const CACHE_FILE = path.join(root, "data", "fortune-cache.json");
const TIMEOUT_MS = 20000;
const PROMPT_VERSION = 5;   // 프롬프트·검사 규칙을 바꾸면 올린다 → 예전 캐시는 다시 만든다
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
  // 배포(Railway 등)에서는 .env.local 이 없으므로 호스팅의 환경 변수에서 읽는다
  for (const k of Object.keys(process.env)) if (/^OPENAI_/.test(k) && !out[k]) out[k] = process.env[k];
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

const SYSTEM = `너는 '수면 사주' 서비스의 운세가다. 아래 '오늘의 메모'로 '오늘 하루의 운세'를 쓴다. 수면 리포트나 건강 조언이 아니다. 메모에 없는 운·사실·숫자를 지어내지 않는다.

출력은 JSON 네 칸: headline, fortune, lucky_time, lucky_color.

[headline] 오늘 운의 한 줄 제목, 25자 안팎. 수면 상태를 설명하지 말고 오늘의 기운을 말한다. 유형 이름을 그대로 쓰지 않는다.
  예) "밀고 나가는 일마다 힘이 실리는 날"

[fortune] 정확히 4문장.
 ① 오늘 잘 풀리는 일 — 메모의 good_luck 항목 전부를 운세 말투로 한 문장에 담고(항목마다 운 이름과 근거 숫자), 근거 수면 숫자를 같은 문장에 붙인다. good_luck이 비어 있으면 평소 리듬이 안정적인 날이라고 쓴다.
 ② 메모의 lucky_time과 그 시간에 할 구체적인 일.
 ③ 조심할 점과 대처법 — 메모의 caution_luck 항목 전부(운 이름과 근거 숫자)를 쓰고 오늘 바로 할 수 있는 구체적 행동으로 마무리한다. caution_luck이 비어 있으면 good_luck을 더 살릴 구체적 행동을 쓴다.
 ④ 메모의 lucky_color를 쓴 마무리 한 문장.

[규칙]
- 문장의 절반은 운세 말투("~운이 따르는 날이에요", "길한 시간", "기운이 실려요", "작은 구설이 따를 수 있어요"), 나머지 절반은 오늘 할 수 있는 구체적 행동이다. 운세 말투 문장에는 근거 수면 숫자가 같은 문장에 들어간다.
- good_luck과 caution_luck의 항목을 모두 반영하고(각 항목의 운 이름을 문장에 그대로 쓴다), good_luck 항목을 조심할 일처럼, caution_luck 항목을 좋은 일처럼 쓰지 않는다. 메모에 없는 '체력운 하락' 같은 말도 쓰지 않는다. 렘 수면이 많은 것은 아이디어·대화운이지 구설이 아니다. 그 밖의 운은 지어내지 않는다.
- "스트레칭, 산책, 충분한 휴식" 같은 일반 건강 조언은 쓰지 않는다. 같은 뜻을 반복하지 않는다.
- 숫자는 메모에 있는 것만 쓴다. "평소보다 29분 더 깊이 잔 덕분에"처럼 풀어 쓴다. 행동에 붙는 횟수·길이는 숫자 대신 "한 번 더", "두 번" 같은 한글로 쓴다.
- 시각은 메모의 lucky_time 표현 그대로만 쓴다. lucky_time, lucky_color 칸에는 메모 값을 그대로 옮긴다.
- 수면 단계 용어는 '깊은 수면'과 '렘 수면'만 쓴다. 의료 진단, 병명, 위험 경고, 불안을 키우는 말은 쓰지 않는다. 덜 잔 날도 다정하게.
- 이름을 부를 때는 "○○님".

[예시: 깊은 수면 +29분, 렘 수면 -17분, lucky_time 오후 2시~5시, lucky_color 딥블루]
headline: 밀고 나가는 일마다 힘이 실리는 날
fortune: 평소보다 29분 더 깊이 잔 덕분에 오늘은 몸으로 부딪히는 일마다 운이 따르는 날이에요. 길한 시간은 오후 2시~5시, 이때 시작한 작업은 끝까지 밀고 나갈 힘이 붙어요. 다만 렘 수면이 평소보다 17분 짧아 말에는 작은 구설이 따를 수 있으니, 단톡방 답장은 한 번 더 읽고 보내세요. 행운의 색 딥블루를 하나 걸치고 나가면 오늘의 집중력을 지켜줄 거예요.`;

const SCHEMA = {
  name: "fortune",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      headline: { type: "string" },
      fortune: { type: "string" },
      lucky_time: { type: "string" },
      lucky_color: { type: "string" },
    },
    required: ["headline", "fortune", "lucky_time", "lucky_color"],
  },
};

// 문장 속 숫자가 전부 메모에 있는지, 금지어가 없는지 확인
function check(result, memo) {
  if (!result || ["headline", "fortune", "lucky_time", "lucky_color"].some((k) => typeof result[k] !== "string")) return "형식";
  const allowed = new Set((JSON.stringify(memo).match(/\d+/g) || []).map(Number));
  const text = result.headline + " " + result.fortune;
  for (const n of text.match(/\d+/g) || []) if (!allowed.has(Number(n))) return `메모에 없는 숫자 ${n}`;
  if (/얕은\s*수면|비\s*렘|서파|불면증|질환|진단|위험|스트레칭|산책|충분한\s*휴식/.test(text)) return "금지어";
  // 시각은 메모의 lucky_time 시(時)나 깬 시각 표현만 허용
  const luckyHours = new Set((memo.lucky_time.match(/\d+(?=시)/g) || []));
  const wakeClocks = memo.wakes.match(/(새벽|오전|오후|밤) \d+시경/g) || [];
  for (const m of text.match(/(?:(?:새벽|오전|오후|밤|아침|저녁)\s*)?\d+\s*시(?!간)(?:\s*경)?/g) || []) {
    const hour = (m.match(/\d+/) || [])[0];
    if (!luckyHours.has(hour) && !wakeClocks.some((w) => m.replace(/\s/g, "") === w.replace(/\s/g, ""))) return `메모에 없는 시각 '${m}'`;
  }
  const KW = { "실행운": /실행|몸을 쓰|미뤄/, "체력운": /체력|무리|힘을 아|여유/, "아이디어": /아이디어|대화|기획|사람/, "구설": /구설|말실수|실수|말/,
    "집중이": /집중|동시에|한 가지/, "전체": /전체|전반|모든 일|하루 전체/, "속도": /속도|천천히|무리|서두르/ };
  for (const it of memo.good_luck.concat(memo.caution_luck)) {
    if (/^(속도|전체)/.test(it.luck)) continue;   // 점수 기반 항목은 4문장에 못 담으면 생략 가능
    const kw = Object.keys(KW).find((k) => it.luck.startsWith(k));
    if (kw && !KW[kw].test(result.fortune)) return `오늘의 운 '${it.luck}'을 문장에 반영할 것`;
  }
  if (!result.fortune.includes(memo.lucky_color)) return `행운의 색 '${memo.lucky_color}'을 문장에 쓸 것`;
  if (!result.fortune.includes(memo.lucky_time.split("~")[0])) return `행운의 시간 '${memo.lucky_time}'을 문장에 쓸 것`;
  const sentences = result.fortune.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length !== 4) return `문장 수 ${sentences.length} (4문장이어야 함)`;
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
        console.warn(`[fortune] ${key} 시도 ${t + 1} 규칙 위반(${problem}):`, result && result.headline, "/", result && result.fortune);
      }
      if (problem) throw new Error("규칙 위반: " + problem);
      const L = Saju.luck(A);   // 행운의 시간·색은 코드 값이 정답
      result = { ...result, lucky_time: L.lucky_time, lucky_color: L.lucky_color, lucky_color_hex: L.lucky_color_hex };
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
