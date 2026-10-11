// 内容加载：考点分类 + 题库（支持 data/questions/*.json 分片合并）
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, "..");
export const DATA_DIR = join(ROOT, "data");

export function loadTaxonomy() {
  const raw = readFileSync(join(DATA_DIR, "taxonomy.json"), "utf8");
  const tax = JSON.parse(raw);
  tax._points = new Map();
  tax._domains = new Map();
  for (const d of tax.domains) {
    tax._domains.set(d.id, d);
    for (const sa of d.subareas) {
      for (const p of sa.points) {
        tax._points.set(p.id, { ...p, domain: d.id, domainName: d.name, domainNameZh: d.nameZh, subarea: sa.id, subareaName: sa.name, subareaNameZh: sa.nameZh, weight: d.weight });
      }
    }
  }
  return tax;
}

export function loadQuestions() {
  const dir = join(DATA_DIR, "questions");
  let files = [];
  if (existsSync(dir)) {
    files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  }
  const all = [];
  for (const f of files) {
    const arr = JSON.parse(readFileSync(join(dir, f), "utf8"));
    for (const q of arr) all.push(q);
  }
  return all;
}

export function loadCompareCards() {
  const p = join(DATA_DIR, "compare-cards.json");
  if (!existsSync(p)) return [];
  return JSON.parse(readFileSync(p, "utf8"));
}

export function loadCharts() {
  const p = join(DATA_DIR, "charts.json");
  if (!existsSync(p)) return [];
  return JSON.parse(readFileSync(p, "utf8"));
}

export function pointPath(tax, pointId) {
  const p = tax._points.get(pointId);
  if (!p) return null;
  return p;
}
