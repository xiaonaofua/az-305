// 内容加载（Node 用：测试与 tools/ 脚本）。浏览器端见 src/local-api.js。
//
// 题库按分片放在 data/questions/*.json。静态网站无法列目录，所以另有一份清单
// data/questions/index.json 列出全部分片；浏览器按清单加载。
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { indexTaxonomy } from "./taxonomy.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, "..");
export const DATA_DIR = join(ROOT, "data");
export const QUESTIONS_DIR = join(DATA_DIR, "questions");
export const MANIFEST_PATH = join(QUESTIONS_DIR, "index.json");

export function loadTaxonomy() {
  return indexTaxonomy(JSON.parse(readFileSync(join(DATA_DIR, "taxonomy.json"), "utf8")));
}

/** 目录里实际存在的分片文件名（不含清单本身），按名称排序。 */
export function listShardFiles() {
  if (!existsSync(QUESTIONS_DIR)) return [];
  return readdirSync(QUESTIONS_DIR)
    .filter((f) => f.endsWith(".json") && f !== "index.json")
    .sort();
}

export function readManifest() {
  if (!existsSync(MANIFEST_PATH)) return [];
  return JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
}

/** 按目录内容重写清单。新增分片后调用（tools/extend-questions.js 会自动调用）。 */
export function writeManifest() {
  const files = listShardFiles();
  writeFileSync(MANIFEST_PATH, JSON.stringify(files, null, 2) + "\n", "utf8");
  return files;
}

export function loadQuestions() {
  const all = [];
  for (const f of listShardFiles()) {
    for (const q of JSON.parse(readFileSync(join(QUESTIONS_DIR, f), "utf8"))) all.push(q);
  }
  return all;
}

function loadOptionalJson(name) {
  const p = join(DATA_DIR, name);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : [];
}

export const loadCompareCards = () => loadOptionalJson("compare-cards.json");
export const loadCharts = () => loadOptionalJson("charts.json");
