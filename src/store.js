// 学习进度持久化（本地 JSON，原子写入）
import { readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./content.js";

const PROGRESS_PATH = join(DATA_DIR, "progress.json");

const EMPTY = () => ({
  version: 1,
  attempts: [],   // 作答记录
  dailySets: {},  // date -> { questionIds:[], extra:[ [ids] ], completed:false }
  designJournal: [] // 设计推演记录
});

export function load() {
  if (!existsSync(PROGRESS_PATH)) return EMPTY();
  try {
    const data = JSON.parse(readFileSync(PROGRESS_PATH, "utf8"));
    return { ...EMPTY(), ...data };
  } catch {
    return EMPTY();
  }
}

export function save(progress) {
  const tmp = PROGRESS_PATH + ".tmp";
  writeFileSync(tmp, JSON.stringify(progress, null, 2), "utf8");
  renameSync(tmp, PROGRESS_PATH);
}

export function reset() {
  save(EMPTY());
}

export function progressExists() {
  return existsSync(PROGRESS_PATH);
}
