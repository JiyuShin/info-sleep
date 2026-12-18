const http = require("http");
const fs = require("fs");
const path = require("path");
const { getFortune } = require("./lib/fortune");
const { recast } = require("./lib/recast");
const { tts } = require("./lib/tts");

const port = Number(process.env.PORT) || 3000;
const root = __dirname;
const publicDir = path.join(root, "public");
const dataDir = path.join(root, "data");

// 사용자 데이터(data/users.json)는 요청마다 다시 읽는다: 파일을 고치면 바로 반영
function readUsers() {
  return JSON.parse(fs.readFileSync(path.join(dataDir, "users.json"), "utf8"));
}

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

// ── 자동 새로고침: public/ 안 파일(또는 /demo의 index.html)이 바뀌면 열린 페이지가 알아서 다시 불러온다 ──
// 자동 새로고침은 개발(yarn dev)에서만. 배포(Railway, NODE_ENV=production)에서는 끈다
const DEV = !(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.NODE_ENV === "production");
const reloadClients = new Set();
const LIVE_RELOAD_SNIPPET = `<script>
(function(){var es=new EventSource("/__livereload"),lost=false;
function reload(){try{if(window.__lrSave)window.__lrSave();}catch(e){}location.reload();}   // 보던 화면을 저장해 두고 새로고침(페이지가 이어서 보여 줌)
es.onmessage=reload;
es.onerror=function(){lost=true;};
es.onopen=function(){if(lost)reload();};   // 서버가 재시작됐다가 다시 연결되면 새로고침
})();
</script>`;
let reloadTimer = null;
function scheduleReload(file) {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    console.log(`changed: ${file || "?"} → reload ${reloadClients.size} page(s)`);
    for (const client of reloadClients) client.write("data: reload\n\n");
  }, 120);
}
if (DEV) {
  fs.watch(publicDir, { recursive: true }, (_event, file) => {
    if (file && /^((recast|tts)([\\/]|$)|public$)/.test(file)) return;   // 재주조 결과 저장은 새로고침 사유가 아니다
    scheduleReload(file);
  });
  fs.watch(path.join(root, "index.html"), () => scheduleReload("index.html"));
  fs.watch(path.join(dataDir, "users.json"), () => scheduleReload("data/users.json"));
}

function getFilePath(urlPath) {
  if (urlPath === "/") return path.join(publicDir, "intro.html");
  if (urlPath === "/demo" || urlPath === "/demo/") {
    return path.join(root, "index.html");
  }
  if (urlPath === "/data/users.json") return path.join(dataDir, "users.json");
  // /users/[id] → 사용자 페이지 하나를 같이 쓴다(없는 id는 404)
  const userMatch = /^\/users\/([a-z0-9_-]+)\/?$/i.exec(urlPath);
  if (userMatch) {
    try {
      if (readUsers().users.some((u) => u.id === userMatch[1])) return path.join(publicDir, "user.html");
    } catch (error) {
      console.error("users.json:", error.message);
    }
    return path.join(publicDir, "__missing__");
  }

  const relativePath = decodeURIComponent(urlPath).replace(/^\/+/, "");
  const filePath = path.resolve(publicDir, relativePath);
  return filePath.startsWith(`${publicDir}${path.sep}`) ? filePath : null;
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);

  if (url.pathname === "/__livereload") {
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    response.write(": connected\n\n");
    reloadClients.add(response);
    const ping = setInterval(() => response.write(": ping\n\n"), 25000);
    request.on("close", () => {
      clearInterval(ping);
      reloadClients.delete(response);
    });
    return;
  }

  // 오늘의 운세(GPT): POST /api/fortune {id, date}
  if (url.pathname === "/api/fortune") {
    if (request.method !== "POST") {
      response.writeHead(405, { Allow: "POST" });
      response.end();
      return;
    }
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 10000) request.destroy();
    });
    request.on("end", async () => {
      let status = 500;
      let body = { error: "server error" };
      try {
        const { id, date } = JSON.parse(raw || "{}");
        ({ status, body } = await getFortune(readUsers(), String(id || ""), String(date || "")));
      } catch (error) {
        console.error("[fortune]", error.message);
        status = 400;
        body = { error: "bad request" };
      }
      response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify(body));
    });
    return;
  }

  // 운세 읽어주기(OpenAI 음성): POST /api/tts {id, date} → {url}
  if (url.pathname === "/api/tts") {
    if (request.method !== "POST") {
      response.writeHead(405, { Allow: "POST" });
      response.end();
      return;
    }
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 10000) request.destroy();
    });
    request.on("end", async () => {
      let status = 500;
      let body = { error: "server error" };
      try {
        const { id, date } = JSON.parse(raw || "{}");
        ({ status, body } = await tts(readUsers(), { id: String(id || ""), date: String(date || "") }));
      } catch (error) {
        console.error("[tts]", error.message);
        status = 400;
        body = { error: "bad request" };
      }
      response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify(body));
    });
    return;
  }

  // 재주조(GPT 이미지 편집): POST /api/recast {id, date, ratios, image(PNG data URL)}
  if (url.pathname === "/api/recast") {
    if (request.method !== "POST") {
      response.writeHead(405, { Allow: "POST" });
      response.end();
      return;
    }
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 16 * 1024 * 1024) request.destroy();
    });
    request.on("end", async () => {
      let status = 500;
      let body = { error: "server error" };
      try {
        const { id, date, image } = JSON.parse(raw || "{}");
        ({ status, body } = await recast(readUsers(), { id: String(id || ""), date: String(date || ""), image }));
      } catch (error) {
        console.error("[recast]", error.message);
        status = 400;
        body = { error: "bad request" };
      }
      response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify(body));
    });
    return;
  }

  const filePath = getFilePath(url.pathname);

  if (!filePath) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    if (statError || !stats.isFile()) {
      response.writeHead(404);
      response.end("Not Found");
      return;
    }

    const contentType =
      contentTypes[path.extname(filePath).toLowerCase()] ||
      "application/octet-stream";

    // 개발용 서버라 캐시를 끈다: 바뀐 SVG·HTML이 항상 새로 내려가게
    const headers = { "Content-Type": contentType, "Cache-Control": "no-store" };

    if (contentType.startsWith("text/html")) {
      fs.readFile(filePath, "utf8", (readError, html) => {
        if (readError) {
          response.writeHead(500);
          response.end("Read error");
          return;
        }
        const withReload = !DEV ? html : html.includes("</body>")
          ? html.replace("</body>", `${LIVE_RELOAD_SNIPPET}\n</body>`)
          : html + LIVE_RELOAD_SNIPPET;
        response.writeHead(200, headers);
        response.end(withReload);
      });
      return;
    }

    // 영상은 브라우저가 부분(Range)으로 나눠 받는다(사파리는 이게 없으면 재생을 안 한다)
    headers["Accept-Ranges"] = "bytes";
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || "");
    if (range && (range[1] || range[2])) {
      const size = stats.size;
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end) {
        response.writeHead(416, { "Content-Range": `bytes */${size}` });
        response.end();
        return;
      }
      headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
      headers["Content-Length"] = end - start + 1;
      response.writeHead(206, headers);
      fs.createReadStream(filePath, { start, end }).pipe(response);
      return;
    }

    headers["Content-Length"] = stats.size;
    response.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(response);
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Local: http://localhost:${port}`);
  console.log(`Demo:  http://localhost:${port}/demo`);
  console.log(`Users: http://localhost:${port}/users/sinjiyu · /users/kimyugyeom · /users/kimyeonji`);
});
