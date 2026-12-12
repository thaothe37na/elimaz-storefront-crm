// Generates apps/storefront-giftstatus/src/styles/lab.css from the approved lab (preset p10, "bản đầy đủ"): the lab's
// own CSS source text (base lab <style> + src/full.css) with the lab-only frame rules dropped, inactive option
// variants dropped, @container shop → @media (the page is the container), and lab h3 section titles also matching h2.
// Usage (from the app folder): node scripts/gen-lab-css.mjs [out]   — default out: src/styles/lab.css.
// The lab source lives in docs/design/lab (copied from the 03–04/11 lab session on 06/11/2026). Change the look there
// first, then run this; never edit lab.css by hand.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lab = resolve(app, "docs/design/lab");
const html = readFileSync(lab + "/elimaz-lab.before-p10.html", "utf8");
const base = html.slice(html.indexOf("<style>") + 7, html.indexOf("</style>"));
const full = readFileSync(lab + "/src/full.css", "utf8");
const LAB = /\.(lab|lab-head|presets|preset|controls|ctl|seg|stage|dev|phone|laptop|laptop-outer|laptop-fit|screen|score|scroll|lab-full|tag10|rec|dots|cap|card)(?![\w-])|\[data-frame|#cap|^body|^:root|^\*$|^button$|^:focus-visible|\.shop\.layer|^\.lab|^\.score/;
const DROP = /\.shop(\.[\w-]+)*\.(hd-dai|hd-mo|card-day-du|ot-kinh|ot-hop)(?![\w-])/;
const ACTIVE = ["v-full", "hd-trang", "card-gon", "ot-gach"];
const fix = sel => sel.replace(/\.shop((?:\.[\w-]+)*)/g, (m, cls) => { let s = ".shop"; for (const c of cls.split(".").filter(c => c && !ACTIVE.includes(c))) s += c === "on-home" ? ":has(.home-root)" : "." + c; return s; });
const h2 = s => s.startsWith(".shop") ? s.replace(/(\s)h3(?![\w-])/g, "$1:is(h2, h3)") : s;
const out = postcss.root();
for (const src of [base, full]) {
  const root = postcss.parse(src);
  root.walkRules(rule => {
    if (rule.parent?.type === "atrule" && /keyframes/.test(rule.parent.name)) return;
    const keep = rule.selectors.filter(s => !LAB.test(s) && !DROP.test(s)).map(fix).map(h2);
    if (!keep.length) rule.remove(); else rule.selectors = keep;
  });
  root.walkAtRules("container", a => { a.name = "media"; a.params = a.params.replace(/^shop\s*/, ""); });
  root.walkDecls("container", d => d.remove());
  // The page is the container on the web: full-width bars measure against their own box (100%), sizes against the window.
  root.walkDecls(d => { if (d.value.includes("cqi")) d.value = d.value.replace(/100cqi/g, "100%").replace(/(\d*\.?\d+)cqi/g, "$1vw"); });
  // The lab's 1280px content frame becomes --frame (lab-adapt.css): 1280px up to 1439px, wider on big screens
  // (owner 04/11: "2 bên rộng ra để hiển thị nhiều nội dung hơn").
  root.walkDecls(d => { if (d.value.includes("1280px")) d.value = d.value.replace(/1280px/g, "var(--frame, 1280px)"); });
  let again = true;
  while (again) { again = false; root.walkAtRules(a => { if (a.nodes && !a.nodes.some(n => n.type !== "comment") ) { a.remove(); again = true; } }); }
  root.walkComments(c => c.remove());
  out.append(root.nodes);
}
const head = `/*
 * Generated from the approved design lab "Thanh lịch tối giản · bản đầy đủ" (preset p10, owner 03/11/2026) by
 * scripts/gen-lab-css.mjs from docs/design/lab: the lab's own shop rules, unchanged. Do not edit by hand; page-only adjustments
 * (fixed overlays, real widths) live in lab-adapt.css. --s-* are the lab palette "Trắng thanh lịch". Section titles the
 * lab set as h3 also match h2, so the page keeps a proper heading order.
 */
.shop { --s-bg: #ffffff; --s-surface: #f5f2ef; --s-rule: #e8e2dc; --s-ink: #2b2624; --s-muted: #6e6560; --s-band: #2b2624; --s-on-band: #ffffff; --s-buy: #c0392b; --s-on-buy: #ffffff; --s-sale: #c0392b; --s-soft: #fcf2ef; --s-top: #f5f2ef; --s-on-top: #2b2624; --s-ok: #3e6252; --s-r: 2px; --display: var(--font-display); --body: var(--font-body); }
`;
writeFileSync(resolve(app, process.argv[2] ?? "src/styles/lab.css"), head + out.toString().replace(/\n{3,}/g, "\n\n") + "\n");
console.log("ok");
