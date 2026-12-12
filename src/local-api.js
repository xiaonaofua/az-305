// 浏览器端的“本地服务器”：题库从静态文件加载，进度存在 localStorage。
//
// 不需要任何后端，所以整个应用可以直接放在 GitHub Pages 上。
// 进度只在当前浏览器里；换设备时用「导出进度 / 导入进度」搬过去。
import { indexTaxonomy } from "./taxonomy.js";
import { createApp, emptyProgress, normalizeProgress } from "./core.js";
import { DESIGN_SCENARIOS } from "./design-scenarios.js";

// 键名按考试区分（如 az305-study.progress），同一域名下的两个应用互不干扰
let examSlug = "exam";
const storageKey = () => `${examSlug}-study.progress`;
const dataUrl = (name) => new URL(`../data/${name}`, import.meta.url);

async function fetchJson(name, { optional = false } = {}) {
  const res = await fetch(dataUrl(name), { cache: "no-cache" });
  if (!res.ok) {
    if (optional) return [];
    throw new Error(`加载 ${name} 失败（HTTP ${res.status}）`);
  }
  return res.json();
}

const localStorageStore = {
  load() {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return emptyProgress();
    try {
      return normalizeProgress(JSON.parse(raw));
    } catch {
      return emptyProgress();
    }
  },
  save(progress) {
    localStorage.setItem(storageKey(), JSON.stringify(progress));
  },
  reset() {
    localStorage.removeItem(storageKey());
  }
};

let appPromise = null;

function getApp() {
  appPromise ??= (async () => {
    const [taxonomy, shards, charts, compareCards] = await Promise.all([
      fetchJson("taxonomy.json"),
      fetchJson("questions/index.json"),
      fetchJson("charts.json", { optional: true }),
      fetchJson("compare-cards.json", { optional: true })
    ]);
    examSlug = taxonomy.exam.toLowerCase().replace(/[^a-z0-9]/g, "");
    const parts = await Promise.all(shards.map((f) => fetchJson(`questions/${f}`)));
    return createApp({
      tax: indexTaxonomy(taxonomy),
      questions: parts.flat(),
      charts,
      compareCards,
      scenarios: DESIGN_SCENARIOS,
      storage: localStorageStore
    });
  })();
  return appPromise;
}

/** 与原来 fetch("/api/...").then(r => r.json()) 同形的接口。 */
export async function api(path, opt) {
  return (await getApp()).handle(path, opt);
}

/** 把进度下载成 JSON 文件（备份或换设备用）。 */
export function exportProgress() {
  const progress = localStorageStore.load();
  const blob = new Blob([JSON.stringify(progress, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${examSlug}-progress-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return progress.attempts.length;
}

/** 读入导出的 JSON 文件，覆盖当前进度。返回作答记录条数。 */
export async function importProgress(file) {
  const progress = normalizeProgress(JSON.parse(await file.text()));
  localStorageStore.save(progress);
  return progress.attempts.length;
}
