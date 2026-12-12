// 按 data/questions/ 下的实际分片重写清单 data/questions/index.json。
import { writeManifest } from "../src/content.js";

const files = writeManifest();
console.log(`题库清单已更新：${files.length} 个分片`);
