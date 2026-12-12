// 考点分类的索引（纯函数，浏览器和 Node 共用）

/** 给 taxonomy.json 的内容加上 _points / _domains 两个索引，原对象就地修改并返回。 */
export function indexTaxonomy(tax) {
  tax._points = new Map();
  tax._domains = new Map();
  for (const d of tax.domains) {
    tax._domains.set(d.id, d);
    for (const sa of d.subareas) {
      for (const p of sa.points) {
        tax._points.set(p.id, {
          ...p,
          domain: d.id,
          domainName: d.name,
          domainNameZh: d.nameZh,
          subarea: sa.id,
          subareaName: sa.name,
          subareaNameZh: sa.nameZh,
          weight: d.weight
        });
      }
    }
  }
  return tax;
}
