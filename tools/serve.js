// 本地预览用的静态服务器（零依赖）。线上由 GitHub Pages 提供，不需要它。
//   npm run serve        然后打开 http://localhost:3210
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { ROOT } from "../src/content.js";

const PORT = Number(process.env.PORT) || 3210;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, "http://local").pathname);
  const filePath = normalize(join(ROOT, pathname === "/" ? "index.html" : pathname));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403).end("forbidden");
    return;
  }
  try {
    if (!(await stat(filePath)).isFile()) throw new Error();
    res.writeHead(200, { "Content-Type": MIME[extname(filePath)] || "application/octet-stream" });
    res.end(await readFile(filePath));
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(PORT, () => console.log(`本地预览: http://localhost:${PORT}`));
