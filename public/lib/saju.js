/* 수면 사주 공용 계산 모듈 — 브라우저(window.Saju)와 서버(require) 양쪽에서 같은 계산을 쓴다.
   흐름: 수면 기록 → 같은 사람의 나머지 밤 평균과 비교(z) → 4가지 유형 비율 → 오늘의 악보·색·메모 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Saju = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var TYPES = ["gold", "steel", "intuit", "low"];

  /* 소리 세트 4종 (기존 데모의 화음·음색 설정 그대로) */
  var PAL = {
    gold: {name: "황금 활력", color: "#e8b860", key: "B♭ 장조", bpmOff: 18, padOff: 500, bellBase: 2.2,
      reverbDecay: 5, reverbWet: 0.42, layer: "상승 아르페지오",
      chords: [["Bb1", ["D4", "F4", "A4", "C5"]], ["G1", ["Bb3", "D4", "F4", "A4"]], ["Eb1", ["G3", "Bb3", "D4", "F4"]], ["F1", ["Bb3", "C4", "F4", "G4"]]],
      fallback: {headline: "막힘 없이 차오르는 황금 활력의 날",
        wellness_fortune: "깊은 수면과 렘 수면이 함께 받쳐 준 밤이라 오늘은 새로 시작하는 일이 막힘 없이 굴러갑니다. 오전 중에 미뤄 둔 큰일부터 손대고, 오후에는 사람을 만나 아이디어를 넓혀 보세요. 특히 오래 붙잡고 있던 일이 한 번에 풀리는 순간을 기대해보세요."}},
    steel: {name: "강철 체력", color: "#7d88e8", key: "E 장조", bpmOff: 8, padOff: 0, bellBase: 2.6,
      reverbDecay: 5, reverbWet: 0.28, layer: "킥과 베이스 반복",
      chords: [["E1", ["G#3", "B3", "D#4", "F#4"]], ["C#1", ["E3", "B3", "D#4", "F#4"]], ["A0", ["A3", "B3", "C#4", "E4"]], ["B0", ["B3", "E4", "F#4"]]],
      fallback: {headline: "몸은 단단하게 버텨 주는 날",
        wellness_fortune: "깊은 수면이 몸을 든든하게 채워 줘서 오늘은 꾸준히 밀고 나가는 일이 잘됩니다. 오전에는 몸을 쓰는 일이나 정리 작업을 하고, 오후에는 생각이 많이 드는 일은 짧게 나눠 처리해 보세요. 특히 끝까지 해냈다는 뿌듯함을 기대해보세요."}},
    intuit: {name: "번뜩이는 직관", color: "#e39ad0", key: "D 리디안", bpmOff: 4, padOff: 900, bellBase: 2.0,
      reverbDecay: 5, reverbWet: 0.42, layer: "유리 벨 반짝임",
      chords: [["D2", ["F#3", "A3", "C#4", "E4", "G#4"]], ["B1", ["D4", "F#4", "A4", "C#5"]], ["G1", ["B3", "D4", "F#4", "A4", "C#5"]], ["A1", ["A3", "B3", "C#4", "E4"]]],
      fallback: {headline: "생각이 먼저 도착하는 직관의 날",
        wellness_fortune: "렘 수면이 넉넉했던 밤이라 오늘은 아이디어를 떠올리고 연결하는 일이 잘됩니다. 머리가 맑은 오전에 기획이나 글쓰기를 하고, 오후에는 몸을 아껴 가볍게 움직여 보세요. 특히 문득 떠오른 생각이 좋은 답이 되는 순간을 기대해보세요."}},
    low: {name: "방전 주의보", color: "#8fc7ad", key: "A 단조", bpmOff: -6, padOff: -500, bellBase: 3.6,
      reverbDecay: 7, reverbWet: 0.42, layer: "느린 심장 박동과 숨소리",
      chords: [["A0", ["C4", "E4", "G4", "B4"]], ["F0", ["A3", "C4", "E4", "G4"]], ["C1", ["G3", "C4", "D4", "E4"]], ["G0", ["G3", "C4", "D4", "E4"]]],
      fallback: {headline: "천천히 달래며 채우는 날",
        wellness_fortune: "평소보다 짧게 쉰 밤이라 오늘은 새로 벌이기보다 하던 일을 차분히 지키는 일이 잘됩니다. 오전에는 꼭 필요한 일만 고르고, 오후에는 짧은 산책이나 낮잠으로 숨을 돌려 보세요. 특히 작은 일을 하나씩 끝내며 마음이 가벼워지는 저녁을 기대해보세요."}}
  };

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function stats(arr) {
    var m = arr.reduce(function (a, b) { return a + b; }, 0) / arr.length;
    var sd = Math.sqrt(arr.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / arr.length) || 1;   // 기존 데모와 같은 모집단 표준편차
    return {m: m, sd: sd};
  }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) {
    var a = seed >>> 0;
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function degree(z) { var a = Math.abs(z); return a < 0.3 ? "살짝" : a < 1.0 ? "뚜렷" : "압도적"; }
  function toMin(hhmm) { var p = hhmm.split(":"); return (+p[0]) * 60 + (+p[1]); }
  // 취침 → 각 시각까지 걸린 분 (자정을 넘기면 하루를 더한다)
  function since(bed, t) { var d = toMin(t) - toMin(bed); return d < 0 ? d + 1440 : d; }
  function clockWord(hhmm) {
    var m = toMin(hhmm), h = Math.floor(m / 60) % 24; if (m % 60 >= 45) h = (h + 1) % 24;
    var lab = h < 6 ? "새벽" : h < 12 ? "오전" : h < 18 ? "오후" : "밤";
    return lab + " " + ((h % 12) || 12) + "시경";
  }
  function hm(min) { return Math.floor(min / 60) + "시간" + (min % 60 ? " " + (min % 60) + "분" : ""); }
  function hexToRgb(h) { var n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgbToHex(c) { return "#" + c.map(function (v) { var s = Math.round(clamp(v, 0, 255)).toString(16); return s.length < 2 ? "0" + s : s; }).join(""); }

  /* 4가지 유형 비율: x = tanh(z깊은/1.5), y = tanh(z렘/1.5) */
  function ratiosFrom(zd, zr, total) {
    var x = Math.tanh(zd / 1.5), y = Math.tanh(zr / 1.5);
    var r = {gold: (1 + x) * (1 + y) / 4, steel: (1 + x) * (1 - y) / 4, intuit: (1 - x) * (1 + y) / 4, low: (1 - x) * (1 - y) / 4};
    if (total < 360) {                                     // 안전 규칙: 6시간 미만이면 황금 활력은 0, 나머지를 합 1로
      var s = r.steel + r.intuit + r.low; r.gold = 0;
      r.steel /= s; r.intuit /= s; r.low /= s;
    }
    return r;
  }

  function analyse(user, date) {
    var nights = user.nights, i = -1;
    for (var k = 0; k < nights.length; k++) if (nights[k].date === date) i = k;
    if (i < 0) throw new Error("no night " + date + " for " + user.id);
    var n = nights[i], others = nights.filter(function (_, j) { return j !== i; });   // 선택한 밤은 평균에서 뺀다
    var sd = stats(others.map(function (x) { return x.deep; })), sr = stats(others.map(function (x) { return x.rem; }));
    var zd = clamp((n.deep - sd.m) / sd.sd, -3, 3), zr = clamp((n.rem - sr.m) / sr.sd, -3, 3);
    var ratios = ratiosFrom(zd, zr, n.total);
    var order = TYPES.slice().sort(function (a, b) { return ratios[b] - ratios[a]; });
    var main = order[0], mixed = ratios[order[1]] >= 0.2 ? order[1] : null;
    var P = PAL[main];

    // 오늘의 악보: 템포·밝기·벨 간격·잔향은 4가지 유형 값을 비율로 가중 평균
    function w(f) { return TYPES.reduce(function (s, t) { return s + ratios[t] * f(PAL[t], t); }, 0); }
    var inBed = since(n.bed, n.wake);
    var score = {
      bpm: Math.round(64 + 0.12 * n.quality + w(function (p) { return p.bpmOff; })),
      padCutoff: Math.round(1500 + 15 * n.quality + w(function (p) { return p.padOff; })),
      droneThick: clamp(1 + 0.6 * zd, 0.4, 2),
      droneCutoff: Math.round(clamp(600 - 250 * zd, 200, 600)),
      bellGap: clamp(w(function (p) { return p.bellBase; }) * (sr.m / n.rem), 1.4, 7),
      reverbDecay: w(function (p) { return p.reverbDecay; }),
      reverbWet: w(function (p) { return p.reverbWet; }),
      layers: TYPES.reduce(function (o, t) { o[t] = ratios[t] >= 0.05 ? ratios[t] : 0; return o; }, {}),   // 0.05 미만 층은 끈다
      wakes: n.wakeTimes.map(function (t) { return clamp(since(n.bed, t) / inBed, 0.02, 0.98); })          // 깬 시각 → 곡 안의 위치
    };
    // 포인트 색: 네 유형 색을 비율로 섞는다
    var rgb = [0, 0, 0];
    TYPES.forEach(function (t) { var c = hexToRgb(PAL[t].color); for (var j = 0; j < 3; j++) rgb[j] += ratios[t] * c[j]; });

    return {
      user: user, n: n, index: i, zd: zd, zr: zr, ratios: ratios, main: main, mixed: mixed, P: P,
      dDeep: Math.round(n.deep - sd.m), dRem: Math.round(n.rem - sr.m), avgDeep: sd.m, avgRem: sr.m,
      score: score, color: rgbToHex(rgb), seed: hash(user.id + "-" + date)
    };
  }

  /* 오늘의 운 — 코드가 계산한다 (GPT는 문장으로만 옮긴다) */
  var LUCKY = {
    steel: [["베이비블루", "#a9cdf5"], ["페리윙클", "#8f9bea"], ["딥블루", "#2f4fa8"]],
    intuit: [["라벤더", "#c9b5ee"], ["오키드핑크", "#e39ad0"], ["딥바이올렛", "#6a3aa8"]],
    gold: [["아이보리골드", "#efdca0"], ["허니골드", "#e8b860"], ["앰버", "#d98a1c"]],
    low: [["민트", "#a8e6cf"], ["세이지", "#8fb89a"], ["딥포레스트", "#2f6b4f"]]
  };
  var CORNER = {gold: [1, 1], steel: [1, -1], intuit: [-1, 1], low: [-1, -1]};
  function hourWord(h) {
    h = ((h % 24) + 24) % 24;
    var lab = h < 6 ? "새벽" : h < 12 ? "오전" : h < 18 ? "오후" : "밤";
    return {lab: lab, txt: ((h % 12) || 12) + "시"};
  }
  function luckyTime(wake) {   // 기상 시각 + 2~5시간
    var m = toMin(wake), a = Math.floor(m / 60) + 2, b = Math.floor(m / 60) + 5;
    var x = hourWord(a), y = hourWord(b);
    return x.lab + " " + x.txt + "~" + (x.lab === y.lab ? "" : y.lab + " ") + y.txt;
  }
  function luck(A) {
    var n = A.n, zd = A.zd, zr = A.zr, items = [];
    var dp = A.dDeep, rp = A.dRem;
    function up(v) { return "평소보다 " + Math.abs(v) + "분 " + (v > 0 ? "더 길었어요" : "더 짧았어요"); }
    if (zd >= 0.3) items.push({good: true, luck: "실행운 상승", use: "몸을 쓰는 일, 미뤄 둔 일 끝내기", basis: "깊은 수면이 " + up(dp)});
    else if (zd <= -0.3) items.push({luck: "체력운 하락", use: "일정을 빡빡하게 채우지 않기", basis: "깊은 수면이 " + up(dp)});
    if (zr >= 0.3) items.push({good: true, luck: "아이디어·대화운 상승", use: "기획, 사람 만나기, 연락하기", basis: "렘 수면이 " + up(rp)});
    else if (zr <= -0.3) items.push({luck: "구설 주의", use: "말이나 메시지에서 생기는 실수 조심", basis: "렘 수면이 " + up(rp)});
    if (n.wakeCount >= 2) items.push({luck: "집중이 끊기는 운", use: "여러 일을 동시에 벌이지 않기", basis: "밤중에 " + n.wakeCount + "번 깸"});
    if (n.quality >= 80) items.push({good: true, luck: "전체 운 상승", use: "", basis: "수면 점수 " + n.quality + "점"});
    else if (n.quality <= 60) items.push({luck: "속도 조절", use: "", basis: "수면 점수 " + n.quality + "점"});
    var c = CORNER[A.main], dev = (zd * c[0] + zr * c[1]) / Math.SQRT2;
    var lv = dev < 0.8 ? 0 : dev < 1.8 ? 1 : 2, pick = LUCKY[A.main][lv];
    return {items: items, lucky_time: luckyTime(n.wake), lucky_color: pick[0], lucky_color_hex: pick[1]};
  }

  /* GPT에 넘길 '오늘의 메모' — 숫자는 여기 있는 것만 쓴다 */
  function memo(A) {
    var n = A.n, pct = function (v) { return Math.round(v * 100); };
    function diff(d, z, label) {
      return {label: label, minutes: Math.abs(d), direction: d === 0 ? "평소와 같음" : d > 0 ? "평소보다 많음" : "평소보다 적음", strength: degree(z),
        phrase: d === 0 ? "평소와 같은 " + label : "평소보다 " + Math.abs(d) + "분 " + (d > 0 ? "더 긴 " : "더 짧은 ") + label};
    }
    return {
      name: A.user.name,
      night: n.date.replace("-", "월 ").replace(/^0/, "") + "일 밤",
      type_ratios: TYPES.map(function (t) { return {type: PAL[t].name, percent: pct(A.ratios[t])}; }),
      main_type: PAL[A.main].name + " " + pct(A.ratios[A.main]) + "%",
      mixed_type: A.mixed ? PAL[A.mixed].name + " " + pct(A.ratios[A.mixed]) + "%" : "없음",
      deep_sleep: diff(A.dDeep, A.zd, "깊은 수면"),
      rem_sleep: diff(A.dRem, A.zr, "렘 수면"),
      total_sleep: hm(n.total),
      wakes: n.wakeCount ? n.wakeCount + "번 (" + n.wakeTimes.map(clockWord).join(", ") + ")" : "한 번도 깨지 않음",
      sleep_quality: n.quality + "점",
      good_luck: luck(A).items.filter(function (x) { return x.good; }),
      caution_luck: luck(A).items.filter(function (x) { return !x.good; }),
      lucky_time: luck(A).lucky_time,
      lucky_color: luck(A).lucky_color
    };
  }

  /* GPT를 못 쓸 때의 기본 운세 — 같은 '오늘의 운' 항목으로 코드가 직접 쓴다 */
  function fallback(A) {
    var L = luck(A), it = L.items, first = it[0], act = it.filter(function (x) { return x.use; });
    var a = act[0], b = act[1];
    var s1 = first ? first.basis + ". 오늘의 운은 '" + first.luck + "'이에요." : "평소와 비슷한 리듬이라 오늘은 무난하게 흘러가는 날이에요.";
    var s2 = "길한 시간은 " + L.lucky_time + "이에요." + (a ? " 이때 " + a.use + "을 해 보세요." : " 이때 중요한 일을 두면 좋아요.");
    var s3 = b ? "다만 '" + b.luck + "' 기운이 있으니 " + b.use + "을 마음에 두세요." : "큰 변수 없이 흘러가니 평소 하던 대로 가면 돼요.";
    var s4 = "행운의 색 " + L.lucky_color + " 하나로 오늘의 기운을 단단히 잡아 보세요.";
    return {headline: PAL[A.main].fallback.headline, fortune: [s1, s2, s3, s4].join(" "), lucky_time: L.lucky_time,
      lucky_color: L.lucky_color, lucky_color_hex: L.lucky_color_hex, source: "fallback"};
  }

  return {TYPES: TYPES, PAL: PAL, clamp: clamp, rng: rng, hash: hash, degree: degree, clockWord: clockWord, hm: hm,
    since: since, ratiosFrom: ratiosFrom, analyse: analyse, memo: memo, luck: luck, fallback: fallback};
});
