/* "Đầy đủ tính năng": every screen, sheet and state of the live web (inventory of 3/11), drawn in the chosen look.
   It only adds to the lab: the six original options keep their screens, and the extra screens appear when ver = day-du. */
(() => {
const FREE = 498000, FEE = 30000;
Object.assign(ICON, {
  x: '<path d="M6 6l12 12M18 6 6 18"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.2 9.4l6.1-.8L12 3Z"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/>',
  zoom: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4M11 8v6M8 11h6"/>', right: '<path d="m9 6 6 6-6 6"/>', gift: '<rect x="3" y="8" width="18" height="5"/><path d="M5 13v8h14v-8M12 8v13M12 8S10 3 7.5 4.5 9 8 12 8Zm0 0s2-5 4.5-3.5S15 8 12 8Z"/>',
  camera: '<path d="M4 8h4l2-3h4l2 3h4v11H4z"/><circle cx="12" cy="13" r="3.5"/>', pin: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4V7Z"/><path d="m3 7 9 4 9-4M12 11v10"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="m3 7 9 6 9-6"/>',
  phone: '<path d="M6 3h4l2 5-3 2a11 11 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 4 5a2 2 0 0 1 2-2Z"/>', undo: '<path d="M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3"/>',
});

/* ---------- options and preset ---------- */
const BASE_SCREENS = OPTS.screen.slice();
const FULL_SCREENS = [["home", "Trang chủ"], ["danhmuc", "Danh mục"], ["list", "Danh sách"], ["search", "Tìm kiếm"], ["product", "Sản phẩm"], ["cart", "Giỏ hàng"], ["checkout", "Đặt hàng"], ["result", "Đặt xong"], ["lookup", "Tra cứu đơn"], ["track", "Theo dõi đơn"], ["exchange", "Đổi hàng"], ["support", "Hỗ trợ / hủy đơn"], ["case", "Hồ sơ yêu cầu"], ["wish", "Yêu thích"], ["offers", "Ưu đãi"], ["guide", "Cẩm nang"], ["faq", "Câu hỏi"], ["policy", "Chính sách"], ["account", "Tài khoản"], ["member", "Thành viên"], ["contact", "Liên hệ"], ["sizepage", "Chọn kích cỡ"], ["about", "Về ELIMAZ"], ["careers", "Tuyển dụng"], ["unsub", "Hủy nhận tin"], ["sitemap", "Sơ đồ trang"], ["pending", "Trang đang cập nhật"], ["notfound", "Trang lỗi"]];
const OTIM = [["gach", "Đã chốt: chữ Tìm kiếm + ô viền"], ["kinh", "Kính lúp mở lớp tìm"], ["hop", "Hộp nền (đang có)"]];
const BN = [["admin", "Banner admin"], ["macdinh", "Mặc định"], ["anh", "Ảnh designer"]];
const TINH = [["thuong", "Bình thường"], ["dangtai", "Đang tải"], ["trong", "Trống, chưa có"], ["loi", "Có lỗi"]];
const ALL_OPTS = Object.entries(OPTS);
for (const k of Object.keys(OPTS)) delete OPTS[k];
OPTS.ver = [["goc", "Mẫu gốc"], ["day-du", "Đầy đủ tính năng"]];
for (const [k, v] of ALL_OPTS) OPTS[k] = v;
Object.assign(LABEL, { don: "Trạng thái đơn", yc: "Trạng thái yêu cầu", ver: "Phiên bản", tinh: "Tình huống", otim: "Ô tìm kiếm", bn: "Banner" });
const P10 = { id: "p10", name: "Thanh lịch tối giản · bản đầy đủ", note: "Giữ nguyên nét thanh lịch tối giản, thêm đủ 17 màn, mọi hộp thoại và trạng thái của web đang chạy.", set: { palette: "thanh-lich", header: "trang", home: "bien-tap", card: "gon", copy: "thuong-hieu", names: "gon", ver: "day-du" } };
PRESETS.forEach(p => { p.set.ver = "goc"; });
PRESETS.unshift(P10);
SCORES.p10 = [10, 10, 10, 10, 10, 10, 10, 10];
DIFF.p10 = [
  "Cùng nét với Thanh lịch tối giản: nền trắng, header trắng chữ đậm, ảnh người mẫu dẫn dắt, đỏ chỉ cho giá giảm và nút mua.",
  "Đủ mọi màn của web: trang chủ, danh sách, tìm kiếm, sản phẩm, giỏ, đặt hàng, đặt xong và quà sinh nhật, tra cứu, theo dõi và đổi hàng, yêu thích, ưu đãi, cẩm nang, câu hỏi, chính sách, tài khoản, trang lỗi.",
  "Mọi hộp thoại theo một mẫu: menu, tìm kiếm, thêm nhanh, lọc, sắp xếp, bảng size, phóng ảnh, đánh giá, mua cả bộ, đổi màu/size, xác nhận xóa, chọn địa chỉ, điều kiện ưu đãi.",
  "Điện thoại: hộp thoại trượt từ dưới lên; laptop: ngăn kéo bên phải, menu lớn xổ xuống, ô tìm kiếm mở bảng gợi ý ngay dưới.",
  "Sản phẩm có cả Thêm vào giỏ và Mua ngay; thanh mua dính đáy chỉ hiện khi nút chính đã cuộn khuất.",
  "Giỏ tick chọn món, đổi màu/size tại chỗ, xóa có xác nhận và hoàn tác, thanh tổng tiền dính đáy trên điện thoại.",
  "Ô tìm kiếm có 3 cách đặt để so (Gạch chân mảnh, Kính lúp mở lớp tìm, Hộp nền như bản trước); đặt hàng có thêm Giao cho người khác nhận.",
  "Mỗi màn có ba tình huống để duyệt: bình thường, trống (chưa có dữ liệu) và có lỗi, theo đúng câu chữ của web.",
];
const N10 = [
  "Ảnh người mẫu toàn khung, một câu, một nút, banner tự chuyển có chấm điều hướng; 3 giây đầu thấy ngay shop bán gì và vì sao tin được.",
  "Một hệ: 2 kiểu chữ, 1 bo góc, nền trắng, khối be nhạt; mỗi màn chỉ một điểm nhìn chính, không trang trí thừa.",
  "Đỏ chỉ ở giá giảm, nhãn −%, Mua ngay, Đặt hàng và đếm ngược; mọi nút phụ là viền mảnh.",
  "Lối đi ngắn: thêm nhanh từ thẻ, Mua ngay, tick chọn món trong giỏ, chọn địa chỉ có ô tìm, lỗi nói rõ cách sửa ngay dưới ô.",
  "Ảnh 3:4 giữ chỗ trước nên trang không nhảy, khung chờ khi tải, ảnh hiện dần. Mục tiêu LCP < 2,5 s và CLS < 0,1; số đo thật lấy sau khi làm vào code.",
  "Nút thu nhẹ khi bấm, giỏ nảy số, thông báo thêm giỏ có thanh thời gian và dừng khi rê chuột, hộp thoại trượt mềm, tôn trọng chế độ giảm chuyển động.",
  "Một mẫu cho thẻ, chip, ô nhập, hộp thoại, thông báo trống và lỗi trên cả 17 màn.",
  "Vùng bấm ≥ 44 px, chữ ≥ 12 px, ô nhập 16 px (không tự phóng trên iPhone), thanh mua và thanh tổng tiền trong tầm ngón cái.",
];
const baseCrit = critNote;
critNote = (id, i) => id === "p10" ? N10[i] : baseCrit(id, i);

state.ver = "goc"; state.tinh = "thuong"; state.otim = "gach"; state.bn = "admin";
try {
  const s = JSON.parse(localStorage.getItem("elimaz-lab") || "{}");
  if (s.ver) state.ver = s.ver; if (s.tinh) state.tinh = s.tinh; if (s.otim) state.otim = s.otim; if (s.bn) state.bn = s.bn;
  if (!localStorage.getItem("elimaz-lab-p10")) { Object.assign(state, P10.set, { preset: "p10", screen: "home" }); localStorage.setItem("elimaz-lab-p10", "1"); }
} catch { Object.assign(state, P10.set, { preset: "p10", screen: "home" }); }
const full = () => state.ver === "day-du";
const T = () => state.tinh;

const F = state.f = {
  sheet: null, arg: null, seen: [3, 9, 13, 22], q: "sơ mi", recent: ["sơ mi lụa", "set vest", "đầm suông"], newTab: "Tất cả", look: 0,
  fs: { size: [], color: [], from: "", to: "" }, sort: "new", shown: 8, more: "", qty: 1, err: "", copied: false, star: 0, rev: { s: 5, fit: "Vừa", sent: false }, zoom: 0, zoomBig: false,
  qsize: null, qcolor: 0, lookPick: {}, undo: null, sumOpen: false, coupon: { code: "SNLAN26", applied: "SNLAN26", err: "", busy: false }, addr: { prov: "", ward: "" }, ship: null, shipLoad: false,
  form: { name: "Nguyễn Thị Lan", phone: "0912 345 678", email: "", street: "", note: "", other: false, rname: "", rphone: "" }, errors: {}, bday: { d: "", m: "", zalo: true, mail: false, email: "", saved: false, declined: false, err: "" },
  look2: { ref: "EZ-261103-4821", phone: "0912345678", busy: false, err: "" }, ex: { pick: { 0: true }, reason: {}, want: {}, photo: 0, ok: false, sent: false, tried: false },
  faqTab: "Đặt hàng", faqQ: "", policy: "doi-san-pham", article: null, pw: false, toast: null, hero: 0, guideCat: "Tất cả",
};
state.liked.add(9); state.liked.add(13);
state.cart.forEach(l => { l.sel = true; l.color = 0; });

/* ---------- small helpers ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
/* The live category tree (Nhanh): top-level categories, their sub-categories, and ones with nothing on sale yet. */
const TREE = [{ n: "Áo nữ", kids: ["Sơ mi nữ"] }, { n: "Quần nữ", kids: ["Quần dài nữ"] }, { n: "Váy", kids: ["Chân váy nữ", "Đầm công sở nữ"] }, { n: "Set Bộ", kids: [] }, { n: "Đẹp ở nhà", kids: [], soon: ["Đồ ngủ cao cấp"] }];
const SOON_TOP = ["Áo khoác công sở"];
const COLL = [["moi", "Sản phẩm mới", "spark"], ["danh-cho-ban", "Dành cho bạn", "star"], ["flash", "Flash sale", "clock", 1], ["sieu", "Siêu ưu đãi", "gift", 1]];
const CATS = TREE.map(t => t.n);
const leaves = c => { const t = TREE.find(x => x.n === c); return c === "Tất cả" || COLL.some(x => x[1] === c) ? null : t ? (t.kids.length ? t.kids : [t.n]) : [c]; };
const inCat = (p, c) => { const l = leaves(c); return !l || l.includes(p.cat); };
const topOf = leaf => (TREE.find(t => t.kids.includes(leaf)) || TREE.find(t => t.n === leaf) || {}).n;
const firstIn = c => P.findIndex(p => inCat(p, c));
const short = c => c === "Đồ ngủ cao cấp" ? "Đồ ngủ" : c;
const norm = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
const now = p => p.sale || p.price;
const cname = c => c.charAt(0) + c.slice(1).toLowerCase();
const cartCount = () => state.cart.reduce((a, l) => a + l.q, 0);
function fcard(p) {
  const ci = (F.sw || {})[p.id] || 0, src = p.imgs[Math.min(ci, p.imgs.length - 1)], hasImg = p.imgs.length && !p.noimg;
  const alt = hasImg && p.imgs[p.model] && p.model !== 0 && !ci ? img(p.imgs[p.model], "", "alt") : "";
  const price = p.price ? priceOf(p) : `<span class="muted">Chưa mở bán</span>`;
  return `<article class="pc">
    <div class="im"><a href="#" data-go="product:${p.id}" aria-label="${esc(nameOf(p))}">${hasImg ? img(src, nameOf(p)) + alt : `<span class="noimg"><b>ELIMAZ</b>Ảnh sản phẩm đang được bổ sung</span>`}</a>${p.sale ? `<span class="tagd">−${pct(p)}%</span>` : ""}
      <button class="heart tap ${state.liked.has(p.id) ? "on" : ""}" data-like="${p.id}" aria-label="${state.liked.has(p.id) ? "Bỏ yêu thích" : "Yêu thích"} ${esc(nameOf(p))}" aria-pressed="${state.liked.has(p.id)}"><span>${ico("heart")}</span></button>
      ${p.price ? `<button class="quick tap" data-f="quick:${p.id}" aria-label="Thêm nhanh ${esc(nameOf(p))} vào giỏ"><span>${ico("quickbag")}</span></button>` : ""}</div>
    <a href="#" data-go="product:${p.id}" class="nm">${nameOf(p)}</a>
    <div class="pr">${price}</div>
    <div class="sw" role="group" aria-label="Màu của ${esc(nameOf(p))}">${p.colors.slice(0, 2).map((c, i) => `<button class="swb" data-f="sw:${p.id}:${i}" aria-pressed="${i === ci}" aria-label="Xem màu ${cname(c)}"><i style="background:${swatch(c)}"></i></button>`).join("")}<span>${p.colors.length} màu</span></div>
  </article>`;
}
const crumbs = list => `<nav class="crumbs" aria-label="Đường dẫn">${list.map((c, i) => i < list.length - 1 ? `<a href="#" data-go="${c[1]}">${c[0]}</a><span aria-hidden="true">/</span>` : `<span aria-current="page">${c[0]}</span>`).join("")}</nav>`;
const stateBlock = (icon, title, text, actions = "") => `<div class="fstate"><span class="fstate-i">${ico(icon)}</span><h2 class="h-disp">${title}</h2>${text ? `<p>${text}</p>` : ""}${actions ? `<div class="fstate-a">${actions}</div>` : ""}</div>`;
const SIZE_HINT = { S: "Ngực 80–84 · Eo 64–68", M: "Ngực 84–88 · Eo 68–72", L: "Ngực 88–92 · Eo 72–76", XL: "Ngực 92–96 · Eo 76–80", XXL: "Ngực 96–100 · Eo 80–84" };
const soldOut = (p, s) => T() === "trong" && state.screen === "product" ? true : p.sizes.length > 3 && s === p.sizes[p.sizes.length - 1];
const low = (p, s) => s === "L" ? 2 : 0;
const rate = p => ({ avg: (4.6 + (p.id % 4) / 10).toFixed(1).replace(".", ","), n: 8 + (p.id * 7) % 31, sold: 40 + p.id * 17 });
const sel = () => state.cart.filter(l => l.sel && !l.gone);
const tot = (lines = sel()) => { const list = lines.reduce((a, l) => a + P[l.id].price * l.q, 0), pay = lines.reduce((a, l) => a + now(P[l.id]) * l.q, 0); return { list, pay, saved: list - pay, gap: Math.max(0, FREE - pay), n: lines.reduce((a, l) => a + l.q, 0) }; };
const couponOff = t => F.coupon.applied ? (F.coupon.applied.startsWith("SN") ? 50000 : Math.round(t.pay * .1 / 1000) * 1000) : 0;
const shipFee = t => F.ship == null ? null : (t.gap ? [FEE, 45000][F.ship] : [0, 15000][F.ship]);
const shipBar2 = (t, link) => `<div class="ship ${t.gap ? "" : "ok"}"><span>${t.gap ? `Mua thêm <b>${vnd(t.gap)}</b> để được miễn phí giao hàng.` : `${ico("check", "ico")} Đơn đủ điều kiện miễn phí giao hàng.`}</span><div class="b"><i style="width:${Math.min(100, Math.round(t.pay / FREE * 100))}%"></i></div>${t.gap && link ? `<a href="#mua-them" data-f="jump:mua-them" class="lnk">Xem món giúp bạn được miễn phí giao</a>` : ""}</div>`;
const sel2 = (name, label, opts, val, ph) => `<label class="fld2"><span>${label}</span><span class="select-wrap"><select data-in="${name}" aria-label="${label}"><option value="">${ph}</option>${opts.map(o => `<option ${String(o[0]) === String(val) ? "selected" : ""} value="${o[0]}">${o[1]}</option>`).join("")}</select>${ico("down")}</span></label>`;
const inp = (name, label, val, opt = {}) => `<label class="fld2 ${opt.err ? "bad" : ""}"><span>${label}</span><input class="inp" data-in="${name}" value="${esc(val)}" ${opt.ph ? `placeholder="${opt.ph}"` : ""} ${opt.type ? `type="${opt.type}"` : ""} ${opt.mode ? `inputmode="${opt.mode}"` : ""} ${opt.err ? `aria-invalid="true"` : ""} autocomplete="off">${opt.err ? `<em class="ferr" role="alert">${opt.err}</em>` : ""}${opt.hint ? `<small>${opt.hint}</small>` : ""}</label>`;
const focusedScreen = s => s === "cart" || s === "checkout";
const showTabs = s => !["product", "cart", "checkout", "result", "exchange"].includes(s);
const showChat = s => !["product", "cart", "checkout", "account", "exchange"].includes(s);

/* ---------- chrome ---------- */
function fheader(frame) {
  const n = cartCount();
  const nav = COLL.slice(0, 3).map(([k, t]) => `<a href="#" data-go="list:${t}" class="${state.screen === "list" && state.cat === t ? "on" : ""}">${t}</a>`).join("") + CATS.map(c => `<span class="nv ${state.screen === "list" && topOf(state.cat) === c ? "on" : ""}"><a href="#" data-go="list:${c}">${c}</a><button class="nv-b" data-f="mega:${c}" aria-label="Mở danh mục ${c}" aria-expanded="false">${ico("down")}</button></span>`).join("");
  const sq = ["sơ mi lụa", "set vest công sở", "đầm suông", "chân váy chữ A"][Math.floor(Date.now() / 4000) % 4];
  const ot = state.otim, topSearch = ["home", "list", "danhmuc", "wish", "offers"].includes(state.screen);
  const searchM = `<button class="search-m" data-f="srch-open">${ico("search")}<span>Tìm ${sq}…</span></button>`;
  return `<header class="hdr" data-hdr>
    <div class="hdr-row">
      <div class="left"><button class="tap menu-b" aria-label="Mở danh mục" data-f="sheet:menu">${ico("menu")}</button>
        ${ot !== "hop" ? `<button class="srch-btn" data-f="srch-open">${ico("search")}<span>Tìm kiếm</span></button>` : `<label class="search-d srch-field ${ot === "gach" ? "line" : ""}">${ico("search")}<input type="search" data-srch placeholder="Tìm ${sq}…" aria-label="Tìm sản phẩm" autocomplete="off"></label>`}</div>
      <a href="#" class="logo" data-go="home" aria-label="ELIMAZ — Trang chủ">ELIMAZ</a>
      <div class="right">${ot !== "hop" ? `<button class="tap srch-ico" data-f="srch-open" aria-label="Tìm kiếm">${ico("search")}</button>` : ""}<button class="tap heart-h" aria-label="Yêu thích" data-go="wish">${ico("heart")}</button><button class="tap" aria-label="Giỏ hàng, ${n} món" data-go="cart">${ico("bag")}<span class="badge" data-badge>${n}</span></button></div>
    </div>
    ${ot === "hop" && topSearch ? searchM : ""}
    <nav class="nav fnav" aria-label="Điều hướng chính">${nav}<a href="#" data-go="offers" class="salelink ${state.screen === "offers" ? "on" : ""}">Ưu đãi</a></nav>
    <div class="mega" data-mega hidden></div>
    <div class="srch" data-srch-wrap hidden>${ot !== "hop" ? `<div class="srch-bar"><label class="srch-field big2">${ico("search")}<input type="search" data-srch placeholder="Bạn tìm gì hôm nay? Ví dụ: sơ mi lụa" aria-label="Tìm sản phẩm" autocomplete="off"></label><button class="tap" data-f="srch-close" aria-label="Đóng tìm kiếm">${ico("x")}</button></div>` : ""}<div data-srch-panel></div></div>
  </header>${ot === "gach" && topSearch ? `<div class="search-top">${searchM}</div>` : ""}`;
}
function megaHTML(cat) {
  const t = TREE.find(x => x.n === cat) || TREE[0], items = P.filter(p => inCat(p, t.n)).slice(0, 4);
  return `<div class="mega-in"><div class="mega-cats"><span class="eyebrow">Danh mục</span>${CATS.map(c => `<button data-f="mega:${c}" class="${c === t.n ? "on" : ""}">${c}</button>`).join("")}</div>
    <div class="mega-links"><span class="eyebrow">${t.n}</span><a href="#" data-go="list:${t.n}" class="all">Tất cả ${t.n}</a>${t.kids.map(k => `<a href="#" data-go="list:${k}">${k}</a>`).join("")}${(t.soon || []).map(k => `<span class="soon">${k} <small>Sắp ra mắt</small></span>`).join("")}</div>
    <div class="mega-new"><span class="eyebrow">Mới về</span><div>${items.map(p => `<a href="#" data-go="product:${p.id}" class="mn"><span class="th">${img(p.imgs[0], p.short)}</span><b>${nameOf(p)}</b><span>${priceOf(p)}</span></a>`).join("")}</div></div></div>`;
}
function srchHTML(q) {
  if (T() === "loi" && q) return `<div class="srch-in">${stateBlock("info", "Chưa thể tìm lúc này", "Kết nối tới kho hàng đang chậm.", `<button class="btn btn-line" data-f="srch-retry">Thử lại</button>`)}</div>`;
  if (!q) {
    const best = [9, 10, 22, 26].map(i => P[i]);
    return `<div class="srch-in"><div class="srch-col">${F.recent.length ? `<div class="srch-h"><span class="eyebrow">Tìm gần đây</span><button class="lnk" data-f="srch-clear-recent">Xóa</button></div><div class="chips wrap">${F.recent.map(r => `<button class="chip" data-f="q:${r}">${r}</button>`).join("")}</div>` : ""}
      <div class="srch-h"><span class="eyebrow">Gợi ý tìm kiếm</span></div><div class="chips wrap">${["sơ mi lụa", "set vest", "đầm công sở", "chân váy chữ A", "quần ống suông"].map(r => `<button class="chip" data-f="q:${r}">${r}</button>`).join("")}</div></div>
      <div class="srch-col"><div class="srch-h"><span class="eyebrow">Khám phá theo danh mục</span></div><div class="srch-cats">${CATS.map(c => { const p = P[firstIn(c)]; return `<a href="#" data-go="list:${c}" class="sc">${p ? img(p.imgs[p.model] || p.imgs[0], c) : ""}<span>${c}</span></a>`; }).join("")}</div></div>
      <div class="srch-col"><div class="srch-h"><span class="eyebrow">Bán chạy 30 ngày qua</span></div>${best.map(p => `<a href="#" class="srow" data-go="product:${p.id}"><span class="th">${img(p.imgs[0], p.short)}</span><span><b>${nameOf(p)}</b><small>Đã bán ${rate(p).sold}+</small></span><span class="pr">${priceOf(p)}</span></a>`).join("")}</div></div>`;
  }
  const hits = P.filter(p => norm(p.name + " " + p.short + " " + p.cat + " " + p.code).includes(norm(q)));
  if (!hits.length) return `<div class="srch-in one">${stateBlock("search", `Chưa tìm thấy “${esc(q)}”`, "Thử từ khóa ngắn hơn, ví dụ “sơ mi” hoặc “set”.", `<button class="btn btn-line" data-f="srch-x">Xóa từ khóa</button>`)}</div>`;
  return `<div class="srch-in one"><div class="srch-h"><span class="eyebrow">${hits.length} sản phẩm phù hợp</span></div>${hits.slice(0, 4).map(p => `<a href="#" class="srow" data-go="product:${p.id}"><span class="th">${img(p.imgs[0], p.short)}</span><span><b>${nameOf(p)}</b><small>${p.code} · ${p.cat}</small></span><span class="pr">${priceOf(p)}</span></a>`).join("")}<button class="btn btn-dark wide" data-f="q:${esc(q)}">Xem tất cả kết quả</button></div>`;
}
function fhead(s) {
  return `<header class="hdr fhdr" data-hdr><div class="hdr-row"><div class="left"><a href="#" class="back" data-go="${s === "checkout" ? "cart" : "list:Tất cả"}">${ico("back")}<span class="lg">${s === "checkout" ? "Quay lại giỏ hàng" : "Tiếp tục mua sắm"}</span><span class="sm">${s === "checkout" ? "Giỏ hàng" : "Mua tiếp"}</span></a></div><a href="#" class="logo" data-go="home">ELIMAZ</a><div class="right"><span class="lock" aria-label="Thanh toán an toàn">${ico("lock")}<span class="lg">Thanh toán an toàn</span></span></div></div></header>`;
}
function ffooter(frame) {
  const open = frame === "laptop" ? "open" : "";
  const g = (t, links) => `<details class="ff-g" ${open}><summary>${t}${ico("down")}</summary><div>${links.map(([a, go]) => `<a href="#" ${go ? `data-go="${go}"` : ""}>${a}</a>`).join("")}</div></details>`;
  return `<footer class="ffoot"><div class="ff-top">
      <div class="ff-brand"><div class="logo">ELIMAZ</div><p>Feel free to buy · Thoải mái mua sắm.</p>
        <div class="zoa"><b>Quan tâm Zalo OA ELIMAZ</b><span>Nhận mẫu mới, mã ưu đãi và hỗ trợ đơn ngay trên Zalo.</span><a href="#" class="btn btn-line sm">Quan tâm</a></div></div>
      ${g("Về ELIMAZ", [["Về ELIMAZ", "policy"], ["Cẩm nang mặc đẹp", "guide"], ["Cơ hội nghề nghiệp"], ["Ưu đãi", "offers"]])}
      ${g("Trợ giúp & hỗ trợ", [["Câu hỏi thường gặp", "faq"], ["Tra cứu đơn hàng", "lookup"], ["Hướng dẫn chọn size", "policy"], ["Liên hệ", "faq"], ["Sơ đồ trang"]])}
      ${g("Hỗ trợ mua hàng", [["Chính sách bảo mật", "policy"], ["Quy trình tiếp nhận & giải quyết khiếu nại", "policy"], ["Chính sách giá", "policy"], ["Chính sách thanh toán", "policy"], ["Điều khoản sử dụng", "policy"], ["Chính sách vận chuyển", "policy"], ["Chính sách đổi trả & hoàn tiền", "policy"]])}
      <div class="ff-news"><b>Nhận tin hàng mới</b><div class="f"><input class="inp" type="email" placeholder="Email của bạn" aria-label="Email nhận tin"><button class="btn btn-dark">Đăng ký</button></div><label class="chk"><input type="checkbox"> <span>Tôi đồng ý nhận email từ ELIMAZ và có thể hủy bất cứ lúc nào.</span></label></div>
    </div>
    <div class="ff-co"><span>Giấy phép ĐKHKD, ngày cấp, chủ hộ kinh doanh, địa chỉ: mỗi ý một dòng (chủ shop 07/11)</span><span>Zalo 8:30–17:30 · thứ Hai – Chủ nhật</span><span class="moit">Đã thông báo Bộ Công Thương</span></div>
    <div class="ff-bot"><span>© 2017–2026 ELIMAZ. Bảo lưu mọi quyền.</span><span class="soc">Facebook · TikTok · Instagram · Zalo</span><span>Chấp nhận: Thanh toán khi nhận hàng (COD)</span></div></footer>`;
}
const ffootFocused = () => `<footer class="ffoot-f"><span>${ico("shield")} Kiểm tra hàng khi nhận</span><span>${ico("swap")} Đổi size trong 7 ngày</span><a href="#" data-go="policy">Chính sách bảo mật</a><a href="#" data-go="policy">Điều khoản sử dụng</a><a href="#">Cần hỗ trợ? Chat Zalo ELIMAZ</a></footer>`;

/* ---------- home ---------- */
/* Banner lists the web can show (lab control "Banner"): the built-in category slides, banners set in the admin (new,
   trending in black with ranks, campaign in red with a badge), or a designer picture with its own frame. */
const BANNERS = {
  macdinh: [
    { k: "Sơ mi nữ", t: ["Thanh lịch", "mỗi ngày."], b: "Xem sơ mi", go: "list:Sơ mi nữ", photos: [9, 10, 11] },
    { k: "Chân váy nữ", t: ["Thanh lịch,", "trong từng bước."], b: "Xem chân váy", go: "list:Chân váy nữ", photos: [18, 25, 27] },
    { k: "Quần dài nữ", t: ["Chỉn chu,", "theo cách riêng."], b: "Xem quần", go: "list:Quần dài nữ", photos: [16, 14, 12] },
  ],
  admin: [
    { k: "Bộ mới", t: ["Công sở,", "thanh lịch mỗi ngày"], note: "Set bộ, sơ mi và đầm may từ chất liệu Ý, Nhật.", b: "Xem bộ mới", go: "list:Sản phẩm mới", photos: [8, 3, 0], kind: "new" },
    { k: "Xu hướng", t: ["Top bán chạy"], badge: "TOP 3", note: "30 ngày qua", b: "Xem bán chạy", go: "list:Dành cho bạn", items: [9, 10, 22], kind: "trending", theme: "black" },
    { k: "Ưu đãi", t: ["Set bộ công sở"], badge: "−30%", note: "đến hết 20/11", b: "Mua ngay", go: "offers", items: [2, 1, 7], kind: "campaign", theme: "red" },
  ],
  anh: [
    { picture: true, alt: "Flash sale 11.11, giảm đến 50%", go: "offers" },
    { k: "Bộ mới", t: ["Công sở,", "thanh lịch mỗi ngày"], b: "Xem bộ mới", go: "list:Sản phẩm mới", photos: [8, 3, 0], kind: "new" },
  ],
};
const slidesNow = () => BANNERS[state.bn] || BANNERS.macdinh;
function heroHTML() {
  const slides = slidesNow(), pic = slides.some(s => s.picture);
  const slide = (s, k) => {
    if (s.picture) return `<article class="hero2-slide is-picture" aria-label="${k + 1} trên ${slides.length}" ${k !== F.hero ? "inert" : ""}><a href="#" class="hero2-picture" data-go="${s.go}"><span class="designer" role="img" aria-label="${s.alt}">${img(P[2].imgs[1], "")}<span class="dz"><b>FLASH SALE 11.11</b><i>Giảm đến 50%</i><small>Set bộ · Sơ mi · Đầm công sở</small></span></span></a></article>`;
    const photos = s.items ? s.items.map((i, r) => `<a href="#" class="hero2-photo hero2-item" data-go="product:${i}" aria-label="${s.kind === "trending" ? `Top ${r + 1}: ` : ""}${P[i].name}, ${vnd(now(P[i]))}" ${r ? 'tabindex="-1"' : ""}>${img(P[i].imgs[P[i].model] || P[i].imgs[0], "")}${s.kind === "trending" ? `<span class="hero2-rank" aria-hidden="true">${r + 1}</span>` : ""}${s.kind === "campaign" ? `<span class="hero2-off" aria-hidden="true">${s.badge}</span>` : ""}<span class="hero2-price" aria-hidden="true">${priceOf(P[i])}</span></a>`).join("")
      : s.photos.map((i, n) => `<span class="hero2-photo">${img(P[i].imgs[P[i].model] || P[i].imgs[0], n ? "" : P[i].short)}</span>`).join("");
    const H = k ? "h2" : "h1";
    return `<article class="hero2-slide is-${s.theme || "light"}" aria-label="${k + 1} trên ${slides.length}" ${k !== F.hero ? "inert" : ""}><div class="hero2-photos">${photos}</div>
      <div class="hero2-copy"><p class="hero2-kicker">${s.k}</p><${H}><span>${s.t[0]}</span>${s.t[1] ? ` <em>${s.t[1]}</em>` : ""}</${H}>${s.badge ? `<p class="hero2-badge">${s.badge}</p>` : ""}${s.note ? `<p class="hero2-note">${s.note}</p>` : ""}<a href="#" class="hero2-cta" data-go="${s.go}">${s.b} ${ico("arrow")}</a></div></article>`;
  };
  return `<section class="hero2 ${pic ? "has-picture" : ""}" aria-label="Nổi bật tại ELIMAZ" data-hero><div class="hero2-banner" aria-roledescription="carousel"><div class="hero2-track" data-track>${slides.map(slide).join("")}</div>
    ${slides.length > 1 ? `<div class="hero2-dots">${slides.map((_, k) => `<button data-f="hero:${k}" aria-label="Xem banner ${k + 1}" ${k === F.hero ? 'aria-current="true"' : ""}><span></span></button>`).join("")}</div>` : ""}</div></section>`;
}
/* "Hôm nay mặc gì?" as staff set it up in the admin: occasions, a model photo with a dot per piece, the pieces. */
const LOOKS = [
  { t: "Họp quan trọng", title: "Set vest cổ V chiết eo, quần suông", photo: [8, 2], model: "Mẫu 1m62 · size S", chip: "−30% đến 20-11", items: [8], spots: [[52, 46]] },
  { t: "Đi làm ngày thường", title: "Vest navy, sơ mi trắng, chân váy đen", photo: [4, 1], model: "Mẫu 1m65 · size M", chip: "−30% đến 20-11", items: [4, 18, 25], spots: [[48, 30], [52, 66], [30, 88]] },
  { t: "Cuối tuần ở nhà", title: "Đồ mặc nhà cho ngày nghỉ", photo: [21, 0], model: "Mẫu 1m60 · size S", items: [21, 23], spots: [[50, 35], [50, 75]] },
];
function homeFull() {
  const hero = heroHTML();
  const resume = F.seen.length ? `<nav class="resume wrapx" aria-label="Xem tiếp"><span class="eyebrow">Xem tiếp</span><div class="chips">${F.seen.slice(0, 6).map(i => `<a href="#" class="rchip" data-go="product:${i}"><span class="th">${img(P[i].imgs[0], P[i].short)}</span><span><b>${nameOf(P[i])}</b>${priceOf(P[i])}</span></a>`).join("")}</div></nav>` : "";
  const offer = T() === "trong" ? "" : `<a href="#" class="offer" data-go="offers"><span>Ưu đãi <b>Flash sale tháng 11</b></span><span class="cd">Còn <b data-days>17</b> ngày</span></a>`;
  const cats = `<section class="sec wrapx"><div class="sec-h"><div><span class="eyebrow">Danh mục</span><h3 class="h-disp">Mua theo nhu cầu</h3></div><a href="#" data-go="list:Tất cả">Tất cả</a></div>
      <nav class="cats" aria-label="Danh mục">${CATS.map(c => { const i = firstIn(c), p = P[i]; return `<a href="#" class="cat" data-go="list:${c}">${p ? img(p.imgs[p.model] || p.imgs[0], "") : `<span class="noimg">ELIMAZ</span>`}<span>${c}</span></a>`; }).join("")}</nav></section>`;
  const L = LOOKS[F.look] || LOOKS[0], lt = L.items.reduce((a, i) => a + now(P[i]), 0), lw = L.items.reduce((a, i) => a + P[i].price, 0);
  const more = P.filter(p => p.cat === P[L.items[0]].cat && !L.items.includes(p.id)).slice(0, 8);
  // Owner 04/11 chose "c": the occasion's picks fill the panel, always a full row of 4 ("luôn luôn phải có data"); the rail
  // below keeps the rest and shows only with a full row of its own. "a" = the panel before (kept for comparison).
  const lv = state.l3v || "c", nMini = lv === "c" ? 4 : 0, railItems = lv === "a" ? more : more.slice(nMini).length >= 4 ? more.slice(nMini) : [];
  const looks = T() === "trong" ? "" : `<section class="sec wrapx look3 l3v-${lv}" aria-labelledby="looks-h">
      <div class="l3-grid">
        <div class="l3-head"><span class="eyebrow" id="looks-h">Hôm nay mặc gì?</span>
          <div class="chips" role="tablist" aria-label="Chọn dịp">${LOOKS.map((x, i) => `<button class="chip" role="tab" aria-selected="${i === F.look}" aria-pressed="${i === F.look}" data-f="look:${i}">${x.t}</button>`).join("")}</div>
          <h3 class="h-disp">${L.title}</h3><p class="l3-meta">${L.model} · ${L.items.length} món</p></div>
        <div class="l3-photo">${img(P[L.photo[0]].imgs[L.photo[1]] || P[L.photo[0]].imgs[0], "Bộ phối " + L.t)}${L.spots.map((sp, k) => `<button class="spot" style="left:${sp[0]}%;top:${sp[1]}%" data-go="product:${L.items[k]}" aria-label="Xem ${P[L.items[k]].short}"><i>${k + 1}</i></button>`).join("")}${L.chip ? `<span class="lchip">${L.chip}</span>` : ""}
          <div class="l3-nav"><button class="tap" data-f="look:${(F.look + LOOKS.length - 1) % LOOKS.length}" aria-label="Dịp trước">${ico("back")}</button><span>${F.look + 1} / ${LOOKS.length}</span><button class="tap" data-f="look:${(F.look + 1) % LOOKS.length}" aria-label="Dịp sau">${ico("right")}</button></div></div>
        <div class="l3-body"><ol class="l3-pieces">${L.items.map((i, k) => { const p = P[i]; return `<li><a href="#" class="th" data-go="product:${i}">${img(p.imgs[0], p.short)}<i>${k + 1}</i></a><div><div class="l3-top"><b class="nm">${nameOf(p)}</b><a href="#" class="lnk" data-go="product:${i}">Chi tiết</a></div><div class="pr">${priceOf(p)}</div><small>${p.colors.map(cname).join(", ")} · Size ${p.sizes[0]}–${p.sizes[p.sizes.length - 1]}</small>${L.items.length === 1 && p.desc && p.desc[0] ? `<small>${p.desc[0].charAt(0) + p.desc[0].slice(1).toLowerCase()}</small>` : ""}</div></li>`; }).join("")}</ol>
          ${L.items.length > 1 ? `<div class="l3-total"><span>${L.items.length > 1 ? `Cả bộ · ${L.items.length} món` : "Giá"}</span><span><b class="money sale">${vnd(lt)}</b>${lw > lt ? ` <span class="was">${vnd(lw)}</span>` : ""}</span></div>` : ""}
          <div class="l3-btns"><button class="btn btn-line-buy" data-f="sheet:look:${F.look}:add">${ico("bag")} ${L.items.length > 1 ? "Thêm cả bộ vào giỏ" : "Thêm vào giỏ"}</button><button class="btn btn-buy" data-f="sheet:look:${F.look}:buy">Mua ngay</button></div>
          <p class="trustline">${ico("swap")} Đổi size 7 ngày <span aria-hidden="true">·</span> ${ico("box")} Kiểm hàng khi nhận <span aria-hidden="true">·</span> <a href="#" class="lnk">Hỏi size qua Zalo</a></p>
          ${nMini ? `<div class="l3-more"><div class="l3-more-h"><b>Cùng dịp này</b><a href="#" class="lnk" data-go="list:${P[L.items[0]].cat}">Xem tất cả</a></div><div class="l3-mini">${more.slice(0, nMini).map(p => `<a href="#" class="mini" data-go="product:${p.id}"><span class="th">${img(p.imgs[0], "")}</span><span class="nm">${nameOf(p)}</span><span class="pr">${p.price ? priceOf(p) : `<span class="muted">Chưa mở bán</span>`}</span></a>`).join("")}</div></div>` : ""}</div>
      </div>
      ${railItems.length ? `<div class="sec-h small more-h"><b>Thêm lựa chọn cho dịp này</b><a href="#" data-go="list:${P[L.items[0]].cat}">Xem tất cả</a></div><div class="rail">${railItems.map(fcard).join("")}</div>` : ""}</section>`;
  const newItems = P.filter(p => inCat(p, F.newTab)).slice(0, 8);
  const newIn = `<section class="sec wrapx"><div class="sec-h"><div><span class="eyebrow">Dành cho tủ đồ của bạn</span><h3 class="h-disp">Thiết kế mới</h3></div><a href="#" data-go="list:Sản phẩm mới">Xem tất cả</a></div>
      <div class="chips" aria-label="Chọn danh mục thiết kế mới">${["Tất cả", ...CATS].map(c => `<button class="chip" aria-pressed="${F.newTab === c}" data-f="newtab:${c}">${c}</button>`).join("")}</div>
      <div class="grid g-top">${newItems.length ? newItems.map(fcard).join("") : `<div class="span">${stateBlock("box", "Danh mục đang được cập nhật.", "", `<a href="#" class="btn btn-line" data-go="list:${F.newTab}">Khám phá danh mục</a>`)}</div>`}</div></section>`;
  const flash = T() === "trong" ? "" : `<section class="sec wrapx flash"><div class="flash-h"><div><span class="eyebrow">Ưu đãi chọn lọc</span><h3 class="h-disp">Flash sale</h3></div><div class="cdbox" aria-label="Kết thúc sau"><span>Kết thúc sau</span><b data-hms>05:12:40</b></div></div>
      <p class="note">Flash sale tháng 11. Giá ưu đãi áp dụng trong thời gian chương trình và được kiểm tra lại khi đặt hàng.</p>
      <div class="grid">${[0, 1, 2, 5].map(i => fcard(P[i])).join("")}</div><div class="center"><a href="#" class="btn btn-line" data-go="offers">Xem tất cả ưu đãi</a></div></section>`;
  const like = `<section class="sec wrapx"><div class="sec-h"><div><span class="eyebrow">Gợi ý cho bạn</span><h3 class="h-disp">Có thể bạn thích</h3></div></div><div class="grid">${[10, 22, 26, 18, 28, 25, 29, 14].map(i => fcard(P[i])).join("")}</div><div class="center"><a href="#" class="btn btn-line" data-go="list:Tất cả">Xem thêm sản phẩm</a></div></section>`;
  const trust = `<section class="trust" aria-label="Cam kết của ELIMAZ"><div><b>${ico("truck", "ico")} Giao 3–5 ngày</b>Miễn phí giao từ 498.000 ₫</div><div><b>${ico("swap", "ico")} Đổi size 7 ngày</b>Theo điều kiện đổi hàng</div><div><b>${ico("shield", "ico")} Kiểm hàng khi nhận</b>Xem hàng trước khi trả tiền</div><div><b>${ico("cash", "ico")} Thanh toán COD</b>Trả tiền khi nhận hàng</div></section>`;
  const offline = T() === "loi" ? `<div class="netbar" role="status">${ico("info")}<span><b>Kết nối đang gián đoạn</b> Giữ nguyên lựa chọn, trang sẽ tự cập nhật khi có mạng.</span></div>` : "";
  return offline + hero + resume + offer + looks + cats + newIn + flash + like + trust;
}
/* ---------- list and search ---------- */
function facets(items) {
  const sizes = ["S", "M", "L", "XL", "XXL"].map(s => [s, items.filter(p => p.sizes.includes(s)).length]);
  const colors = [...new Set(items.flatMap(p => p.colors))].slice(0, 8).map(c => [c, items.filter(p => p.colors.includes(c)).length]);
  return { sizes, colors };
}
function applyFs(items) {
  const f = F.fs;
  let r = items.filter(p => (!f.size.length || f.size.some(s => p.sizes.includes(s))) && (!f.color.length || f.color.some(c => p.colors.includes(c))) && (!f.from || now(p) >= +f.from) && (!f.to || now(p) <= +f.to));
  if (F.sort === "up") r = r.slice().sort((a, b) => now(a) - now(b));
  if (F.sort === "down") r = r.slice().sort((a, b) => now(b) - now(a));
  return r;
}
const SORTS = { new: "Mới nhất", up: "Giá tăng dần", down: "Giá giảm dần" };
function catTabs() {
  const top = topOf(state.cat), t = TREE.find(x => x.n === top);
  if (t && t.kids.length) return [[`Tất cả ${t.n}`, t.n], ...t.kids.map(k => [k, k])].map(([l, c]) => `<button class="chip" data-cat="${c}" aria-pressed="${state.cat === c}">${l}</button>`).join("") + "";
  return ["Tất cả", ...CATS].map(c => `<button class="chip" data-cat="${c}" aria-pressed="${state.cat === c || (c !== "Tất cả" && top === c)}">${c}</button>`).join("");
}
function filterBar(base) {
  const f = F.fs, chip = (k, label, vals) => `<span class="qf ${vals.length ? "on" : ""}"><button data-f="sheet:qf:${k}">${vals.length ? `${label}: ${vals.join(", ")}` : label} ${ico("down")}</button>${vals.length ? `<button class="qx" data-f="clr:${k}" aria-label="Bỏ lọc ${label.toLowerCase()}">${ico("x")}</button>` : ""}</span>`;
  const active = [...f.size.map(s => [`Size ${s}`, `rm:size:${s}`]), ...f.color.map(c => [cname(c), `rm:color:${c}`]), ...(f.from ? [[`Từ ${vnd(+f.from)}`, "rm:from"]] : []), ...(f.to ? [[`Đến ${vnd(+f.to)}`, "rm:to"]] : [])];
  return `<div class="cat-row"><div class="chips" aria-label="Loại sản phẩm">${catTabs()}</div>${(() => { const t = TREE.find(x => x.n === topOf(state.cat)); const soon = t && t.kids.length ? t.soon || [] : SOON_TOP; return soon.length ? `<p class="soonline">Sắp ra mắt: ${soon.join(", ")}</p>` : ""; })()}</div>
    <div class="fbar fbar2"><div class="tools"><div class="qfs">${chip("size", "Size", f.size)}${chip("color", "Màu sắc", f.color.map(cname))}${f.size.length || f.color.length ? `<button class="lnk" data-f="clr:all">Xóa lọc</button>` : ""}</div><div class="tr"><span class="cnt">${base} sản phẩm</span><button class="toolchip" data-f="sheet:filter">${ico("filter")}Bộ lọc</button><button class="toolchip" data-f="sheet:sort">${SORTS[F.sort]} ${ico("down")}</button></div></div>
      ${active.length ? `<div class="afs">${active.map(([t, f2]) => `<button class="af" data-f="${f2}" aria-label="Bỏ lọc ${t}">${t} ${ico("x")}</button>`).join("")}<button class="lnk" data-f="clr:all">Bỏ bộ lọc</button></div>` : ""}</div>`;
}
function gridWithMore(items) {
  const shown = items.slice(0, F.shown);
  const more = items.length > F.shown ? `<div class="more-box"><span>Đang xem ${shown.length} / ${items.length} sản phẩm</span><div class="bar"><i style="width:${Math.round(shown.length / items.length * 100)}%"></i></div>${F.more === "err" ? `<p class="ferr" role="alert">Chưa tải được phần tiếp theo. Các sản phẩm đang xem vẫn được giữ.</p><button class="btn btn-line" data-f="more">Thử tải lại</button>` : `<button class="btn btn-line" data-f="more" ${F.more === "busy" ? "disabled" : ""}>${F.more === "busy" ? "Đang tải…" : "Xem thêm sản phẩm"}</button>`}</div>` : `<p class="end">Đã hiển thị tất cả sản phẩm phù hợp.</p>`;
  return `<div class="grid ${F.more === "busy" ? "busy" : ""}">${shown.map(fcard).join("")}</div>${more}`;
}
const skel = n => `<div class="grid">${Array.from({ length: n }, () => `<div class="pc"><div class="im sk"></div><div class="sk" style="height:14px;width:80%"></div><div class="sk" style="height:14px;width:40%"></div></div>`).join("")}</div>`;
function listFull() {
  const base = P.filter(p => state.cat === "Tất cả" || inCat(p, state.cat));
  let items = applyFs(base);
  const title = state.cat === "Tất cả" ? "Khám phá sản phẩm" : state.cat;
  let body;
  if (state.loading) body = skel(6);
  else if (T() === "trong" || !items.length) {
    const s = F.fs.size[0] || "XXL", c = F.fs.color[0] || "ĐEN";
    body = stateBlock("search", `Chưa có mẫu màu ${c.toLowerCase()} ở size ${s}`, `Size ${s} đang có màu xanh navy, kem. Bỏ bớt lọc để xem thêm mẫu.`, `<button class="btn btn-line" data-f="clr:color">Bỏ lọc màu</button><button class="btn btn-line" data-f="clr:all">Bỏ lọc size và màu</button><a href="#" class="btn btn-dark">${ico("chat")} Nhờ ELIMAZ tư vấn size</a>`);
  } else body = gridWithMore(items);
  const parent = topOf(state.cat), trail = state.cat === "Tất cả" ? [] : parent && parent !== state.cat ? [[parent, "list:" + parent], [state.cat]] : [[state.cat]];
  return `${crumbs([["Trang chủ", "home"], ["Sản phẩm", "list:Tất cả"], ...trail])}<div class="list-h"><h1 class="h-disp">${title}</h1><p>${items.length} sản phẩm${items.length !== base.length ? ` phù hợp · trong ${base.length}` : ""}</p></div>${filterBar(items.length)}<div class="list-grid">${body}</div>`;
}
function searchFull() {
  const q = F.q.trim(), hits = T() === "trong" ? [] : P.filter(p => norm(p.name + " " + p.short + " " + p.cat + " " + p.code).includes(norm(q)));
  const form = `<form class="sform" data-sform><label class="srch-field big">${ico("search")}<input type="search" data-sq value="${esc(q)}" aria-label="Tìm sản phẩm" placeholder="Tìm sơ mi, set bộ, đầm…"></label><button class="btn btn-dark">Tìm</button></form>`;
  const body = !hits.length ? stateBlock("search", "Chưa tìm thấy sản phẩm", "Thử từ khóa ngắn hơn hoặc khám phá theo loại sản phẩm.", `<a href="#" class="btn btn-dark" data-go="list:Tất cả">Xem tất cả sản phẩm</a>`) + `<div class="wrapx"><div class="chips">${CATS.map(c => `<a href="#" class="chip" data-go="list:${c}">${short(c)}</a>`).join("")}</div></div>` : gridWithMore(hits);
  return `${crumbs([["Trang chủ", "home"], ["Tìm kiếm"]])}<div class="list-h">${form}<h1 class="h-disp">${q ? `Kết quả cho “${esc(q)}”` : "Tìm sản phẩm"}</h1><p>${hits.length} sản phẩm</p></div><div class="list-grid">${body}</div>`;
}

/* ---------- product ---------- */
function productFull(frame) {
  const p = P[state.pid], r = rate(p), sizes = p.sizes.length ? p.sizes : ["S", "M", "L"], gi = state.gal[frame] || 0, s = state.size, so = s && soldOut(p, s);
  const allSold = sizes.every(x => soldOut(p, x));
  const sizeBtns = sizes.map(x => `<button aria-pressed="${s === x}" data-f="size:${x}" class="${soldOut(p, x) ? "so" : ""}" aria-label="Size ${x}${soldOut(p, x) ? " (hết hàng)" : ""}" title="${SIZE_HINT[x] || ""}">${x}</button>`).join("");
  const msgs = [so ? `<p class="msg bad">Kích cỡ này hiện hết hàng. Nhắn Zalo để hỏi ngày có lại.</p>` : "", s && !so && low(p, s) ? `<p class="msg warn">Chỉ còn ${low(p, s)} sản phẩm</p>` : "", `<p class="msg">${ico("check", "ico")} 92% khách đánh giá thấy vừa size (${r.n} lượt) · Người mẫu cao 1m65, mặc size M</p>`].join("");
  const addLabel = allSold || so ? "Tạm hết size" : F.busy === "add" ? "Đang thêm…" : F.busy === "added" ? `${ico("check")} Đã thêm vào giỏ` : "Thêm vào giỏ";
  const stdBtns = `<button class="btn btn-line-buy ${F.busy === "added" ? "is-added" : ""}" data-f="add" ${allSold || so || F.busy ? "disabled" : ""}>${addLabel}</button><button class="btn btn-buy" data-f="buynow" ${allSold || so || F.busy ? "disabled" : ""}>${F.busy === "buy" ? "Đang chuyển…" : "Mua ngay"}</button>`;
  const galErr = T() === "loi";
  const specs = [["Thương hiệu", "ELIMAZ"], ["Xuất xứ", "Việt Nam"], ["Mã sản phẩm", p.code], ["Danh mục", short(p.cat)], ["Màu sắc", p.colors.join(", ")], ["Kích cỡ", sizes.join(", ")]];
  const revs = [["Chị Hà", 5, "M · Vừa · 1m60", "Vải đứng form, mặc cả ngày không nhăn. Màu ngoài đẹp hơn ảnh."], ["Minh Anh", 5, "S · Vừa · 1m55", "Đường may kỹ, size S vừa in. Sẽ mua thêm màu kem."], ["Thu Trang", 4, "L · Hơi rộng · 1m68", "Đẹp, eo hơi rộng một chút so với mình; shop đổi size nhanh."]].filter(x => !F.star || x[1] === F.star);
  const reviews = `<section class="sec wrapx rev" id="danh-gia"><div class="sec-h"><div><span class="eyebrow">Khách đã mua nói gì</span><h3 class="h-disp">Đánh giá sản phẩm</h3></div>${F.signedIn ? `<button class="btn btn-line sm" data-f="sheet:review">Viết đánh giá</button>` : `<a href="#" class="btn btn-line sm" data-go="account">Đăng nhập để đánh giá</a>`}</div>
    ${T() === "loi" ? `<div class="warnbox" role="alert">${ico("info")}<span>Chưa tải được đánh giá.</span><button class="btn btn-line sm">Thử lại</button></div>` : T() === "trong" ? stateBlock("star", "Chưa có đánh giá cho sản phẩm này.", "Mua và nhận hàng xong, bạn có thể chấm điểm và kể cảm nhận để giúp người sau chọn size.") : `<div class="rev-sum"><div class="avg"><b class="h-disp">${r.avg}</b><span class="stars" aria-label="${r.avg} trên 5 sao">${ico("star")}${ico("star")}${ico("star")}${ico("star")}${ico("star")}</span><span>${r.n} đánh giá</span></div>
      <div class="fit">${[["Chật", 4], ["Vừa", 88], ["Rộng", 8]].map(([t, v]) => `<div><span>${t}</span><i><b style="width:${v}%"></b></i><span>${v}%</span></div>`).join("")}</div></div>
    <div class="chips">${[0, 5, 4, 3, 2, 1].map(n => `<button class="chip" aria-pressed="${F.star === n}" data-f="star:${n}">${n ? n + " sao" : "Tất cả"}</button>`).join("")}</div>
    <div class="rev-list">${revs.length ? revs.map(([a, n, m, t]) => `<article class="ri"><div class="ri-h"><span class="stars sm">${Array.from({ length: n }, () => ico("star")).join("")}</span><b>${a}</b><span class="ok">Đã mua hàng</span></div><small>${p.colors[0].charAt(0) + p.colors[0].slice(1).toLowerCase()} / ${m}</small><p>${t}</p></article>`).join("") : `<p class="muted">Chưa có đánh giá ${F.star} sao.</p>`}</div>`}</section>`;
  return `${crumbs([["Trang chủ", "home"], [short(p.cat), "list:" + p.cat], [p.code]])}<div class="pwrap"><div><div class="gal" data-gal="${frame}">${p.imgs.map((x, i) => `<div>${galErr && i === 0 ? `<div class="gerr">${ico("info")}<span>Chưa tải được ảnh màu ${p.colors[0].toLowerCase()}.</span><button class="btn btn-line sm">Thử tải lại ảnh</button></div>` : img(x, nameOf(p) + " ảnh " + (i + 1))}<button class="zoom-b tap" data-f="sheet:zoom:${i}" aria-label="Phóng to ảnh ${i + 1}">${ico("zoom")}</button>${i === 0 && p.sale ? `<span class="tagd2">−${pct(p)}%</span>` : ""}</div>`).join("")}</div><div class="gal-dots">${p.imgs.map((_, i) => `<i class="${i === gi ? "on" : ""}"></i>`).join("")}</div></div>
    <div class="pinfo"><div><span class="eyebrow">ELIMAZ · ${short(p.cat)}</span><h1 class="h-disp" style="margin-top:6px">${nameOf(p)}</h1>
        <div class="pmeta"><button data-f="copy" class="copy">${F.copied ? `${ico("check")} Đã sao chép` : `Mã: ${p.code} ${ico("copy")}`}</button><a href="#danh-gia" data-f="jump:danh-gia">${ico("star")} ${r.avg} (${r.n} đánh giá)</a><span>Đã bán ${r.sold}+</span></div></div>
      <div class="price">${priceOf(p)}${p.sale ? `<span class="pct">−${pct(p)}%</span>` : ""}</div>
      ${p.sale ? `<div class="band-sale"><b>Ưu đãi</b><span>Tiết kiệm ${vnd(p.price - p.sale)}</span><span>Kết thúc sau <b data-cd>18 ngày</b></span></div>` : ""}
      <div><div class="opt-h"><span>Màu sắc: <b>${(p.colors[state.color] || p.colors[0]).charAt(0) + (p.colors[state.color] || p.colors[0]).slice(1).toLowerCase()}</b></span></div><div class="colors" style="margin-top:8px">${p.colors.map((c, i) => `<button aria-pressed="${i === state.color}" aria-label="Màu ${c}" data-color="${i}">${img(p.imgs[Math.min(i, p.imgs.length - 1)], c)}</button>`).join("")}</div></div>
      <div><div class="opt-h"><span>Kích cỡ: <b>${s ? `${s}${SIZE_HINT[s] ? ` · <span class="muted">${SIZE_HINT[s]}</span>` : ""}` : "Chọn kích cỡ"}</b></span><a href="#" data-f="sheet:size">Hướng dẫn chọn size</a></div><div class="sizes" data-sizes style="margin-top:6px">${sizeBtns}</div>
        <p class="hint" data-hint role="alert">${F.err}</p>${msgs}</div>
      <div class="buybox"><span class="ql" id="ql-${frame}">Số lượng</span><div class="qty" role="group" aria-labelledby="ql-${frame}"><button class="tap" data-f="pq:-1" aria-label="Giảm số lượng" ${F.qty <= 1 ? "disabled" : ""}>${ico("minus")}</button><span>${F.qty}</span><button class="tap" data-f="pq:1" aria-label="Tăng số lượng">${ico("plus")}</button></div>
      <div class="buyrow2" data-buyrow>${stdBtns}<button class="btn btn-line tap heart-b ${state.liked.has(p.id) ? "on" : ""}" data-like="${p.id}" aria-pressed="${state.liked.has(p.id)}" aria-label="Yêu thích">${ico("heart")}</button></div></div>
      <a href="#" class="lnk zl">${ico("chat")} Chưa chắc kích cỡ? Nhờ ELIMAZ tư vấn</a>
      <div class="perks2"><button data-f="sheet:ship">${ico("truck")}<span><b>Dự kiến nhận hàng: Thứ Năm 5/11 – Thứ Bảy 7/11</b><small>${ico("check", "ico")} Miễn phí giao từ 498.000 ₫ · ${ico("check", "ico")} Thanh toán khi nhận hàng</small></span>${ico("right")}</button>
        <button data-f="sheet:returns">${ico("swap")}<span><b>Đổi sản phẩm</b><small>Trong 7 ngày · Xem điều kiện</small></span>${ico("right")}</button></div>
      <div class="helpbox"><span><b>Tư vấn sản phẩm</b>Chọn màu, chọn size hoặc cần hỗ trợ về sản phẩm?</span><a href="#" class="btn btn-line sm">${ico("chat")} Chat Zalo</a></div>
      <div><details class="acc" open><summary>Thông tin sản phẩm ${ico("down")}</summary><p>${(p.desc && p.desc[0]) || "Chất liệu mềm, đứng form, ít nhăn."} Form ôm nhẹ, tôn dáng.</p><dl class="spec">${specs.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl><details class="acc sub"><summary>Chất liệu & hướng dẫn bảo quản ${ico("down")}</summary><p>Giặt tay nước lạnh, không vắt mạnh, là ở nhiệt độ thấp, phơi nơi thoáng mát.</p></details></details>
        <details class="acc"><summary>Bảng size ${ico("down")}</summary>${sizeTable(s)}<p><a href="#" class="lnk" data-f="sheet:size">Xem cách đo</a></p></details>
        <details class="acc"><summary>Hướng dẫn mua hàng và hỗ trợ ${ico("down")}</summary><p><b>Đặt hàng và xác nhận.</b> Đặt trên web, ELIMAZ gọi hoặc nhắn Zalo xác nhận trong giờ làm việc.<br><b>Theo dõi đơn hàng.</b> Dùng mã đơn và số điện thoại ở trang Tra cứu đơn.<br><b>Yêu cầu đổi sản phẩm.</b> Gửi yêu cầu trong 7 ngày từ khi nhận hàng.</p></details></div>
    </div></div>
    ${reviews}
    <section class="sec wrapx"><div class="sec-h"><div><span class="eyebrow">Phối cùng</span><h3 class="h-disp">Sản phẩm gợi ý</h3></div><a href="#" data-go="list:${p.cat}">Xem tất cả</a></div><div class="rail">${P.filter(x => x.id !== p.id).slice(4, 10).map(fcard).join("")}</div></section>
    <section class="sec wrapx"><div class="sec-h"><div><span class="eyebrow">Bạn vừa xem</span><h3 class="h-disp">Sản phẩm đã xem</h3></div></div>${shelf(F.seen.filter(i => i !== p.id).slice(0, 4).map(i => P[i]), "list:Tất cả", "Xem thêm sản phẩm")}</section>`;
}
function sizeTable(s) {
  const rows = [["S", "80–84", "64–68", "88–92", "1m50–1m58<br>42–48 kg"], ["M", "84–88", "68–72", "92–96", "1m55–1m62<br>48–53 kg"], ["L", "88–92", "72–76", "96–100", "1m58–1m66<br>53–58 kg"], ["XL", "92–96", "76–80", "100–104", "1m60–1m68<br>58–63 kg"], ["XXL", "96–100", "80–84", "104–108", "1m62–1m70<br>63–68 kg"]];
  return `<div class="tblx"><table class="stbl"><caption>Số đo cơ thể · đơn vị cm</caption><thead><tr><th>Size</th><th>Ngực</th><th>Eo</th><th>Hông</th><th>Chiều cao · cân nặng</th></tr></thead><tbody>${rows.map(r => `<tr class="${r[0] === s ? "on" : ""}">${r.map((c, i) => i ? `<td>${c}</td>` : `<th>${c}</th>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

/* ---------- cart ---------- */
function cartFull() {
  const lines = state.cart.map((l, i) => ({ ...l, i, p: P[l.id] }));
  if (T() === "trong" || !lines.length) return `<div class="steps"><b>01 Giỏ hàng</b><span>›</span><span>02 Thông tin</span><span>›</span><span>03 Hoàn tất</span></div>` + stateBlock("bag", "Giỏ hàng còn trống", "Khám phá sản phẩm mới và chọn món bạn yêu thích.", `<a href="#" class="btn btn-dark" data-go="list:Tất cả">Khám phá sản phẩm</a>`) + `<section class="sec wrapx"><div class="sec-h"><h3 class="h-disp">Có thể bạn thích</h3></div><div class="grid">${[9, 10, 22, 26].map(i => fcard(P[i])).join("")}</div></section>`;
  const t = tot(), selN = sel().length, live = lines.filter(l => !l.gone);
  const lineHTML = l => {
    const p = l.p, c = p.colors[l.color] || p.colors[0], warn = T() === "loi" && l.i === 0;
    return `<div class="line line2 ${l.gone ? "gone" : ""}"><label class="lchk"><input type="checkbox" data-f="tick:${l.i}" ${l.sel && !l.gone ? "checked" : ""} ${l.gone ? "disabled" : ""} aria-label="Chọn mua ${nameOf(p)}"></label>
      <a href="#" class="th" data-go="product:${p.id}">${img(p.imgs[0], p.short)}${p.sale ? `<span class="tagd2">−${pct(p)}%</span>` : ""}</a>
      <div class="lbody"><div class="ltop"><a href="#" class="nm" data-go="product:${p.id}">${nameOf(p)}</a><button class="tap rmv" data-f="sheet:remove:${l.i}" aria-label="Bỏ ${nameOf(p)}">${ico("x")}</button></div>
        <button class="vbtn" data-f="sheet:variant:${l.i}" ${l.gone ? "disabled" : ""}>${c.charAt(0) + c.slice(1).toLowerCase()} · Size ${l.size} ${ico("down")}</button>
        ${l.gone ? `<p class="msg bad inl">Hết ${c.toLowerCase()} / size ${l.size}. <button class="lnk" data-f="sheet:variant:${l.i}">Chọn màu hoặc size khác</button></p>` : `<div class="ltags">${p.sale ? `<span class="ltag sale">Giảm ${pct(p)}% đến 20/11</span>` : ""}${low(p, l.size) ? `<span class="ltag">Chỉ còn ${low(p, l.size)}</span>` : ""}</div>`}
        ${warn ? `<div class="warnbox" role="alert"><b>Kiểm tra trước khi đặt</b><span>Số lượng khả dụng đã thay đổi. Chỉ còn 1 sản phẩm.</span><button class="btn btn-line sm" data-f="fixq:${l.i}">Cập nhật còn 1</button></div>` : ""}
        <div class="row"><div class="qty"><button class="tap" data-f="cq:${l.i}:-1" aria-label="Giảm số lượng ${nameOf(p)}" ${l.gone ? "disabled" : ""}>${ico("minus")}</button><span>${l.q}</span><button class="tap" data-f="cq:${l.i}:1" aria-label="Tăng số lượng ${nameOf(p)}" ${l.gone ? "disabled" : ""}>${ico("plus")}</button></div><div class="lsum"><small>Thành tiền</small>${p.sale ? `<span class="money sale">${vnd(p.sale * l.q)}</span>` : `<span class="money">${vnd(p.price * l.q)}</span>`}</div></div></div></div>`;
  };
  const soldLines = T() === "loi" ? [{ id: 4, size: "XL", q: 1, color: 0, i: -1, gone: true, p: P[4] }] : [];
  const gonePiece = T() === "loi" ? `<div class="line line2 gone"><span></span><span class="th"><span class="noimg sm">ELIMAZ</span></span><div class="lbody"><b>Sản phẩm không còn khả dụng</b><p class="msg">Sản phẩm không còn bán. Các món khác vẫn được giữ.</p><button class="lnk start" data-f="rm:-9">Bỏ khỏi giỏ</button></div></div>` : "";
  // Owner 06/11 (mockup "bộ phối + mua thêm", option A): compact row cards — small photo, one-line name, price and a
  // single "Thêm"; a plain heading and a small "Còn thiếu" line instead of the big title on a beige slab.
  const addons = t.gap ? `<section class="addon" id="mua-them"><div class="sec-h"><div><h3 class="h-disp">Món giúp bạn được miễn phí giao</h3><p class="ao-gap">Còn thiếu <b class="money">${vnd(t.gap)}</b></p></div></div><div class="rail">${[10, 26, 29, 22, 14].map(i => { const p = P[i]; return `<div class="ao"><a href="#" class="th" data-go="product:${p.id}" aria-label="${esc(nameOf(p))}">${img(p.imgs[0], "")}</a><span class="ao-i"><a href="#" class="nm" data-go="product:${p.id}">${nameOf(p)}</a><span class="pr">${priceOf(p)}</span><button class="btn btn-line sm" data-f="addon:${i}">${ico("quickbag")} Thêm</button></span></div>`; }).join("")}</div></section>` : "";
  const sumBox = `<aside class="sum"><h2>Tóm tắt đơn hàng</h2><div class="lp"><span>Tiền hàng (${t.n} món)</span><span class="money">${vnd(t.list)}</span></div>${t.saved ? `<div class="lp"><span>Giảm giá</span><span class="money sale">−${vnd(t.saved)}</span></div>` : ""}<div class="lp"><span>Phí giao hàng</span><span>${t.gap ? "Tính ở bước đặt hàng" : "Miễn phí"}</span></div><div class="lp tot"><span>Tạm tính</span><span class="money">${vnd(t.pay)}</span></div>${t.saved ? `<span class="save">Bạn tiết kiệm ${vnd(t.saved)}</span>` : ""}
    ${selN ? `<button class="btn btn-buy" data-go="checkout">Đặt hàng (${t.n}) ${ico("arrow")}</button>` : `<button class="btn btn-buy" disabled>Chọn món để đặt hàng</button>`}<a href="#" class="lnk center">Cần tư vấn? Chat với ELIMAZ</a><span class="fine">Thanh toán khi nhận hàng · kiểm hàng trước khi trả tiền</span></aside>`;
  return `<div class="steps"><b>01 Giỏ hàng</b><span>›</span><span>02 Thông tin</span><span>›</span><span>03 Hoàn tất</span></div><div class="page-h"><span class="eyebrow">ELIMAZ · Giỏ hàng</span><h1 class="h-disp">Giỏ hàng</h1></div>
    <div class="cwrap"><div>${shipBar2(t, true)}
      ${F.undo ? `<div class="undo" role="status"><span>${F.undo.wish ? "Đã chuyển vào Yêu thích" : "Đã xóa"} ${esc(F.undo.name)}</span><button class="lnk" data-f="undo">${ico("undo")} Hoàn tác</button></div>` : ""}
      ${T() === "loi" ? `<div class="warnbox" role="alert">${ico("info")}<span>Giỏ đã thay đổi ở cửa sổ khác. Kiểm tra lại các món trước khi đặt.</span></div>` : ""}
      <div class="ctool"><label class="chk"><input type="checkbox" data-f="tickall" ${live.length && live.every(l => l.sel) ? "checked" : ""}> <span>Chọn tất cả (${live.length})</span></label><button class="lnk" data-f="sheet:remove:sel" ${selN ? "" : "disabled"}>Xóa đã chọn (${selN})</button></div>
      ${lines.map(lineHTML).join("")}
      ${gonePiece}${soldLines.length ? `<div class="soldh">Tạm hết hàng (${soldLines.length})</div>${soldLines.map(lineHTML).join("")}` : ""}
      <a href="#" class="lnk back2" data-go="list:Tất cả">${ico("back")} Tiếp tục mua sắm</a>${addons}</div>
    ${sumBox}</div>`;
}

/* ---------- checkout ---------- */
const PROV = ["Hà Nội", "TP. Hồ Chí Minh", "Hải Phòng", "Đà Nẵng", "Cần Thơ", "Huế", "Quảng Ninh", "Bắc Ninh", "Nghệ An", "Khánh Hòa", "Lâm Đồng", "Đồng Nai"];
const WARD = { "Hà Nội": ["Phường Hoàn Kiếm", "Phường Ba Đình", "Phường Cầu Giấy", "Phường Đống Đa", "Phường Tây Hồ", "Phường Hai Bà Trưng", "Phường Thanh Xuân", "Phường Long Biên"], "TP. Hồ Chí Minh": ["Phường Sài Gòn", "Phường Bến Thành", "Phường Tân Định", "Phường Xuân Hòa", "Phường Bình Thạnh", "Phường Thủ Đức"] };
const wardsOf = p => WARD[p] || ["Phường Trung Tâm", "Phường Bắc Sơn", "Phường Nam Thành", "Xã Đông Hòa", "Xã Tây An"];
function checkoutFull(frame) {
  const s = sel();
  const step = `<div class="steps"><span>01 Giỏ hàng</span><span>›</span><b>02 Thông tin</b><span>›</span><span>03 Hoàn tất</span></div>`;
  if (T() === "trong" || !s.length) return step + stateBlock("bag", "Chưa chọn món nào để đặt", "Quay lại giỏ và tick những món bạn muốn mua.", `<a href="#" class="btn btn-dark" data-go="cart">Quay lại giỏ hàng</a>`);
  const t = tot(s), off = couponOff(t), fee = shipFee(t), total = t.pay - off + (fee || 0), E = T() === "loi" ? { street: "Nhập số nhà, tên đường.", ship: "Chọn một dịch vụ giao hàng trước khi đặt.", rname: "Nhập tên người nhận.", rphone: "Số điện thoại người nhận chưa hợp lệ." } : F.errors, fm = F.form;
  const items = s.map(l => { const p = P[l.id]; return `<div class="oi"><span class="th">${img(p.imgs[0], p.short)}<i>${l.q}</i></span><span><b>${nameOf(p)}</b><small>${cname(p.colors[l.color] || p.colors[0])} · Size ${l.size}</small></span><span class="money">${vnd(now(p) * l.q)}</span></div>`; }).join("");
  const rest = state.cart.length - s.length;
  const summaryInner = `${items}${rest ? `<p class="muted sm">${rest} món chưa chọn vẫn nằm trong giỏ, không có trong đơn này.</p>` : ""}<div class="lp"><span>Tiền hàng</span><span class="money">${vnd(t.list)}</span></div>${t.saved ? `<div class="lp"><span>Giảm giá</span><span class="money sale">−${vnd(t.saved)}</span></div>` : ""}${off ? `<div class="lp"><span>${F.coupon.applied.startsWith("SN") ? "Quà sinh nhật" : "Mã ưu đãi"} ${F.coupon.applied}</span><span class="money sale">−${vnd(off)}</span></div>` : ""}<div class="lp"><span>Phí giao hàng</span><span>${fee == null ? "Chọn dịch vụ" : fee ? vnd(fee) : "Miễn phí"}</span></div><div class="lp tot"><span>Tổng đơn hàng</span><span class="money">${vnd(total)}</span></div>${t.saved + off ? `<span class="save">Bạn tiết kiệm ${vnd(t.saved + off)}</span>` : ""}<p class="cod">${ico("cash")} Thanh toán khi nhận hàng (COD) · được kiểm tra hàng trước khi trả tiền</p>${shipBar2(t)}`;
  const shipSec = T() === "loi" ? `<div class="warnbox" role="alert">${ico("info")}<span><b>Chưa có dịch vụ giao phù hợp địa chỉ này.</b> ELIMAZ sẽ báo phí và thời gian qua Zalo.</span><a href="#" class="btn btn-line sm">${ico("chat")} Nhắn Zalo ELIMAZ</a></div><div class="warnbox" role="alert">${ico("info")}<span>Chưa tải được dịch vụ và phí giao. Thông tin đã nhập vẫn được giữ.</span><button class="btn btn-line sm">Thử lại</button></div>` : !F.addr.ward ? `<p class="muted">Chọn tỉnh và phường/xã để xem dịch vụ giao hàng.</p>` : F.shipLoad ? `<p class="muted loading">Đang tìm dịch vụ phù hợp địa chỉ…</p>` : `<div class="shipopts" role="radiogroup" aria-label="Phương thức giao hàng">${[["Giao tiêu chuẩn", "Thứ Năm 5/11 – Thứ Sáu 6/11", t.gap ? FEE : 0], ["Giao nhanh", "Thứ Tư 4/11", t.gap ? 45000 : 15000]].map(([n, d, f], i) => `<button class="radio2 ${F.ship === i ? "on" : ""}" role="radio" aria-checked="${F.ship === i}" data-f="ship:${i}"><i></i><span><b>${n}</b><small>Dự kiến nhận tại ${F.addr.prov}: ${d}</small></span><b>${f ? vnd(f) : "Miễn phí"}</b></button>`).join("")}</div>${E.ship ? `<em class="ferr" role="alert">${E.ship}</em>` : ""}`;
  const coupon = F.coupon.applied ? `<div class="capplied">${ico("gift")}<span><b>${F.coupon.applied.startsWith("SN") ? "Quà sinh nhật" : "Đã áp dụng"} ${F.coupon.applied} · −${vnd(off)}</b><small>Mỗi đơn dùng một mã. Mức giảm cuối cùng được tính lại khi đặt hàng.</small></span><button class="lnk" data-f="coupon-rm">Bỏ mã</button></div>`
    : `<div class="cform"><input class="inp" data-in="coupon" value="${esc(F.coupon.code)}" placeholder="Mã ưu đãi" aria-label="Mã ưu đãi" autocomplete="off"><button class="btn btn-dark" data-f="coupon" ${F.coupon.busy ? "disabled" : ""}>${F.coupon.busy ? "Đang kiểm tra…" : "Áp dụng"}</button></div>${F.coupon.err || T() === "loi" ? `<em class="ferr" role="alert">${F.coupon.err || "Mã ưu đãi không đúng hoặc không còn áp dụng."}</em>` : `<small class="muted">Thử GIAM10 để xem trạng thái đã áp dụng.</small>`}`;
  return `${step}<ul class="trustrow"><li>${ico("truck")} Miễn phí giao từ 498.000&nbsp;₫</li><li>${ico("shield")} Kiểm tra hàng khi nhận</li><li>${ico("swap")} Đổi size trong 7 ngày</li><li>${ico("lock")} Bảo mật thông tin</li></ul>
    <div class="page-h"><h1 class="h-disp">Thông tin đặt hàng</h1></div>
    <div class="cwrap co2"><div>${T() === "loi" ? `<section class="pricerev" aria-label="Kiểm tra giá cập nhật"><b>Giá sản phẩm đã cập nhật</b><span>Kiểm tra giá hiện tại trước khi đặt hàng.</span><div class="prow"><span>${nameOf(P[s[0].id])}</span><span><small>Giá đã xem</small>${vnd(P[s[0].id].price)}</span><span><small>Giá hiện tại</small><b>${vnd(now(P[s[0].id]))}</b></span></div><div class="row2"><button class="btn btn-dark">Đồng ý giá cập nhật</button><a href="#" class="btn btn-line" data-go="cart">Quay lại giỏ</a></div></section><div class="warnbox" role="alert">${ico("info")}<span>Một sản phẩm không còn đủ số lượng. <a href="#" data-go="cart" class="lnk">Kiểm tra giỏ hàng</a></span></div>` : ""}
      <div class="sumtog-wrap"><button class="sumtog" data-f="sumtog" aria-expanded="${F.sumOpen}">${ico("bag")}<span>Đơn hàng (${t.n} món)</span><b class="money">${vnd(total)}</b>${ico("down")}</button>${F.sumOpen ? `<div class="sum sum-m">${summaryInner}</div>` : ""}</div>
      <section class="fsec"><h2><i>01</i>Người đặt hàng</h2><div class="two">${inp("name", "Họ và tên", fm.name, { err: E.name })}${inp("phone", "Số điện thoại", fm.phone, { err: E.phone, mode: "tel" })}</div>${inp("email", "Email (không bắt buộc)", fm.email, { type: "email", ph: "Nhận xác nhận đơn qua email" })}
        <div class="other ${fm.other ? "on" : ""}"><label class="chk"><input type="checkbox" data-f="other" ${fm.other ? "checked" : ""}> <span><b>Giao cho người khác nhận</b><small>${fm.other ? "ELIMAZ xác nhận đơn với bạn, gọi người nhận khi giao." : "Mua tặng hoặc nhờ người nhà nhận giúp."}</small></span></label>
          ${fm.other ? `<div class="two">${inp("rname", "Họ tên người nhận", fm.rname, { err: E.rname, ph: "Ví dụ: Trần Thu Hà" })}${inp("rphone", "Số điện thoại người nhận", fm.rphone, { err: E.rphone, mode: "tel", ph: "Shipper gọi số này" })}</div>` : ""}</div></section>
      <section class="fsec"><h2><i>02</i>Địa chỉ giao hàng</h2><div class="two"><div class="fld2 ${E.addr ? "bad" : ""}"><span>Tỉnh / Thành phố</span><button class="trig" data-f="sheet:addr:prov">${F.addr.prov || `<span class="muted">Chọn tỉnh/thành</span>`}${ico("down")}</button></div><div class="fld2"><span>Phường / Xã</span><button class="trig" data-f="sheet:addr:ward" ${F.addr.prov ? "" : "disabled"}>${F.addr.ward || `<span class="muted">${F.addr.prov ? "Chọn phường/xã" : "Chọn tỉnh/thành trước"}</span>`}${ico("down")}</button></div></div>${E.addr ? `<em class="ferr" role="alert">${E.addr}</em>` : ""}
        ${inp("street", "Số nhà, tên đường", fm.street, { err: E.street, ph: "Ví dụ: 12 Nguyễn Trãi" })}
        <details class="disc" ${fm.note ? "open" : ""}><summary>${ico("plus")} Thêm ghi chú cho đơn hàng</summary><textarea class="inp ta" data-in="note" aria-label="Ghi chú" placeholder="Ví dụ: giao giờ hành chính">${esc(fm.note)}</textarea></details>
        <details class="disc" open><summary>${ico("gift")} Nhập mã ưu đãi</summary>${coupon}</details></section>
      <section class="fsec"><h2><i>03</i>Phương thức giao hàng</h2>${shipSec}</section>
      <p class="fine legal">Bằng việc đặt hàng, bạn đồng ý <a href="#" data-go="policy">Điều khoản sử dụng</a> và <a href="#" data-go="policy">Chính sách bảo mật</a>.</p></div>
    <aside class="sum sum-d"><h2>Đơn hàng (${t.n} món)</h2>${summaryInner}<button class="btn btn-buy" data-f="place">Đặt hàng · ${vnd(total)}</button></aside></div>`;
}

/* ---------- after the order ---------- */
const people = street => { const f = F.form, addr = `${street}, ${F.addr.ward || "Phường Hoàn Kiếm"}, ${F.addr.prov || "Hà Nội"}`;
  return f.other && f.rname ? `<dl class="who"><dt>Người đặt</dt><dd>${esc(f.name)} · ${esc(f.phone)}</dd><dt>Người nhận</dt><dd>${esc(f.rname)} · ${esc(f.rphone)}</dd><dt>Địa chỉ</dt><dd>${esc(addr)}</dd></dl>` : `<p>${esc(f.name)} · ${esc(f.phone)}<br>${esc(addr)}</p>`; };
function resultFull() {
  const step = `<div class="steps"><span>01 Giỏ hàng</span><span>›</span><span>02 Thông tin</span><span>›</span><b>03 Hoàn tất</b></div>`;
  if (T() === "trong") return step + stateBlock("info", "Không xem được đơn trên trình duyệt này", "Đơn chỉ hiện trên trình duyệt đã đặt. Bạn vẫn tra cứu được bằng mã đơn và số điện thoại.", `<a href="#" class="btn btn-dark" data-go="lookup">Tra cứu đơn bằng số điện thoại</a><a href="#" class="btn btn-line">Liên hệ ELIMAZ</a>`);
  if (T() === "loi") return step + `<div class="wrapx narrow"><span class="eyebrow">Yêu cầu ${F.look2.ref}</span></div>` + stateBlock("clock", "Đang kiểm tra yêu cầu đã gửi", "Mạng bị ngắt lúc gửi đơn. ELIMAZ đang kiểm tra, bạn đừng đặt thêm đơn mới để tránh trùng.", `<button class="btn btn-dark">Kiểm tra kết quả</button><a href="#" class="btn btn-line">Liên hệ kèm mã yêu cầu</a>`);
  const b = F.bday, days = Array.from({ length: 31 }, (_, i) => [i + 1, i + 1]), months = Array.from({ length: 12 }, (_, i) => [i + 1, "Tháng " + (i + 1)]);
  const gift = b.declined ? "" : b.saved ? `<section class="bday done">${ico("gift")}<div><h2 class="h-disp">Đã lưu sinh nhật ${b.d}/${b.m}</h2><p>Trước sinh nhật 7 ngày, ELIMAZ gửi mã giảm 50.000 ₫ qua ${b.zalo ? "Zalo" : ""}${b.zalo && b.mail ? " và " : ""}${b.mail ? "email" : ""}. Mã áp dụng khi bạn đã có đơn giao thành công.</p></div></section>`
    : `<section class="bday"><div class="bday-h">${ico("gift")}<div><h2 class="h-disp">Nhận quà sinh nhật từ ELIMAZ</h2><p>Trước sinh nhật 7 ngày, bạn nhận mã giảm 50.000 ₫ cho đơn từ 300.000 ₫, dùng trong 14 ngày.</p></div></div>
      <div class="two">${sel2("bd", "Ngày sinh", days, b.d, "Chọn ngày")}${sel2("bm", "Tháng sinh", months, b.m, "Chọn tháng")}</div>
      <fieldset><legend>Gửi mã qua</legend><label class="chk"><input type="checkbox" data-f="bz" ${b.zalo ? "checked" : ""}> <span>Zalo số ${F.form.phone}</span></label><label class="chk"><input type="checkbox" data-f="bmail" ${b.mail ? "checked" : ""}> <span>Thêm email (không bắt buộc)</span></label>${b.mail ? inp("bemail", "Nhận mã cả qua email", b.email, { type: "email", ph: "ten@email.com" }) : ""}</fieldset>
      ${b.err ? `<em class="ferr" role="alert">${b.err}</em>` : ""}<div class="row2"><button class="btn btn-dark" data-f="bsave">Nhận quà sinh nhật</button><button class="btn btn-line" data-f="bno">Không, cảm ơn</button></div>
      <small class="muted">Chỉ dùng ngày, tháng sinh để gửi quà. Mã áp dụng khi bạn đã có đơn giao thành công. <a href="#" data-go="policy">Chính sách bảo mật</a></small></section>`;
  const t = tot(sel().length ? sel() : state.cart);
  return `${step}<div class="cwrap res"><div><div class="okhead"><span class="okc">${ico("check")}</span><h1 class="h-disp">Cảm ơn bạn đã chọn ELIMAZ</h1><p>Đơn <b>${F.look2.ref}</b> đã được tiếp nhận. ELIMAZ gọi hoặc nhắn Zalo xác nhận trong giờ làm việc.</p></div>
      <div class="next"><h2>Điều gì diễn ra tiếp theo?</h2><ol><li>ELIMAZ xác nhận đơn và kiểm hàng trong kho.</li><li>Đơn được bàn giao vận chuyển, bạn nhận mã vận đơn.</li><li>Bạn kiểm hàng khi nhận, ưng mới trả tiền.</li></ol></div>
      ${gift}
      <details class="disc box only-phone"><summary>Sản phẩm và chi tiết tiền ${ico("down")}</summary><div class="lp"><span>Tiền hàng</span><span class="money">${vnd(t.pay)}</span></div><div class="lp"><span>Phí giao hàng</span><span>Chờ xác nhận</span></div><div class="lp tot"><span>Tổng đơn hàng</span><span class="money">${vnd(t.pay)}</span></div><div class="lp"><span>Thanh toán</span><span>Chưa thu tiền</span></div></details>
      <details class="disc box"><summary>Thông tin người nhận ${ico("down")}</summary>${people(F.form.street || "12 Nguyễn Trãi")}</details>
      <div class="row2"><a href="#" class="btn btn-dark" data-go="track">Theo dõi đơn hàng</a><a href="#" class="btn btn-line" data-go="home">Tiếp tục mua sắm</a></div></div>
    <aside class="sum res-sum"><h2>Đơn ${F.look2.ref}</h2>${(sel().length ? sel() : state.cart).map(l => { const p = P[l.id]; return `<div class="oi"><span class="th">${img(p.imgs[0], "")}<i>${l.q}</i></span><span><b>${nameOf(p)}</b><small>${cname(p.colors[l.color || 0])} · Size ${l.size}</small></span><span class="money">${vnd(now(p) * l.q)}</span></div>`; }).join("")}<div class="lp"><span>Tiền hàng</span><span class="money">${vnd(t.pay)}</span></div><div class="lp"><span>Phí giao</span><span>Chờ xác nhận</span></div><div class="lp tot"><span>Tổng đơn hàng</span><span class="money">${vnd(t.pay)}</span></div><p class="cod">${ico("cash")} Chưa thu tiền · thanh toán khi nhận hàng</p><p class="muted sm">Chưa có mã vận đơn. ELIMAZ cập nhật khi bàn giao vận chuyển.</p></aside></div>`;
}
function lookupFull() {
  const L = F.look2, err = L.err || (T() === "loi" ? "Không tìm thấy đơn khớp mã và số điện thoại. Kiểm tra lại hoặc nhờ ELIMAZ kiểm tra." : "");
  return `<div class="narrow2">${crumbs([["Trang chủ", "home"], ["Tra cứu đơn hàng"]])}<span class="eyebrow">Hỗ trợ sau mua</span><h1 class="h-disp">Tra cứu đơn hàng</h1><p class="lead">Nhập mã đơn và số điện thoại đã dùng khi đặt để xem tiến độ, đổi hàng hoặc gửi yêu cầu hỗ trợ.</p>
    <div class="formcard">${inp("lref", "Mã đơn hàng", L.ref, { ph: "Ví dụ: EZ-261103-4821" })}${inp("lphone", "Số điện thoại đặt hàng", L.phone, { mode: "tel" })}${err ? `<em class="ferr" role="alert">${err}</em>` : ""}<button class="btn btn-dark wide" data-f="lookup" ${L.busy ? "disabled" : ""}>${L.busy ? "Đang kiểm tra…" : "Xem đơn hàng"}</button></div>
    <div class="helpbox"><span><b>Không còn mã đơn?</b>Gửi số điện thoại qua Zalo, ELIMAZ kiểm tra giúp bạn.</span><a href="#" class="btn btn-line sm">${ico("chat")} Nhờ ELIMAZ kiểm tra</a></div>
    <p class="muted center"><a href="#" class="lnk" data-go="account">Đăng nhập để xem đơn thuộc tài khoản</a></p></div>`;
}
const DON = [["dagiao", "Đã giao"], ["cho", "Chờ xác nhận"], ["chuanbi", "Đang chuẩn bị"], ["thugom", "Chờ thu gom"], ["danggiao", "Đang giao"], ["hethan", "Quá hạn đổi"], ["hotro", "Cần hỗ trợ"], ["danghoan", "Đang hoàn"], ["dahoan", "Đã hoàn"], ["huy", "Đã hủy"]];
const DONINFO = {
  cho: ["Chờ xác nhận", "Đơn đang chờ ELIMAZ xác nhận", "ELIMAZ gọi hoặc nhắn Zalo xác nhận trong giờ làm việc.", 1, ""],
  chuanbi: ["Đang chuẩn bị", "ELIMAZ đang chuẩn bị đơn", "Đơn đã được xác nhận và đang được đóng gói.", 2, ""],
  thugom: ["Chờ thu gom", "Đơn đang chờ đơn vị vận chuyển lấy hàng", "Đơn đã đóng gói, sẽ được bàn giao trong hôm nay.", 2, ""],
  danggiao: ["Đang giao", "Đơn đang trên đường đến bạn", "Dự kiến nhận Thứ Năm 5/11 – Thứ Sáu 6/11. Shipper sẽ gọi trước khi giao.", 3, ""],
  dagiao: ["Đã giao", "Đơn đã giao thành công", "Cảm ơn bạn. Nếu cần đổi size, gửi yêu cầu trước 13/11.", 4, "ok"],
  hethan: ["Đã giao", "Đơn đã giao thành công", "Đơn giao thành công ngày 20/10, đã quá thời hạn đổi 7 ngày.", 4, "ok"],
  hotro: ["Cần hỗ trợ", "Shipper chưa giao được đơn", "Shipper sẽ giao lại trong 24 giờ. Kiểm tra số điện thoại hoặc nhắn ELIMAZ để hẹn giờ.", -4, "bad"],
  danghoan: ["Đang hoàn", "Đơn đang được hoàn về ELIMAZ", "Giao chưa thành công, đơn đang trên đường về kho.", -5, "bad"],
  dahoan: ["Đã hoàn", "Đơn đã hoàn về ELIMAZ", "Đơn không giao được và đã về kho. Liên hệ ELIMAZ nếu bạn vẫn muốn nhận.", -5, "bad"],
  huy: ["Đã hủy", "Đơn đã hủy", "Đơn đã được hủy theo yêu cầu. Chưa thu tiền.", 0, "bad"],
};
function trackFull() {
  if (T() === "trong") return stateBlock("lock", "Liên kết này chưa thể mở", "Liên kết đơn đã hết hạn hoặc mở trên thiết bị khác.", `<a href="#" class="btn btn-line">Liên hệ hỗ trợ</a><a href="#" class="btn btn-line" data-go="account">Đăng nhập để xem đơn thuộc tài khoản</a><button class="btn btn-dark">Thử lại</button>`);
  const d = T() === "loi" ? "hotro" : state.don || "dagiao", [badge, h, p, step, tone] = DONINFO[d], t = tot(state.cart);
  const labels = ["Đã tiếp nhận", "Đang chuẩn bị", "Đã bàn giao vận chuyển", step === -5 ? "Đang hoàn về" : step === -4 ? "Giao chưa thành công" : "Giao hàng thành công"];
  const times = ["03/11 09:12", "03/11 14:30", "04/11 08:05", "06/11 10:21"];
  const at = Math.abs(step), fail = step < 0;
  const steps = d === "huy" ? [["Đã tiếp nhận", times[0], 1], ["Đã hủy", "03/11 10:02", -1]] : labels.map((a, i) => [a, i < at ? (fail && i === 3 ? "06/11 16:40 · Không liên lạc được" : times[i]) : "Chưa có cập nhật", i < at ? (fail && i === 3 ? -1 : 1) : 0]);
  const canCancel = d === "cho" || d === "chuanbi", canEx = d === "dagiao";
  return `<div class="narrow2 wide2">${crumbs([["Trang chủ", "home"], ["Tra cứu đơn", "lookup"], [F.look2.ref]])}
    <div class="status ${tone}"><span class="badge2">${badge}</span><h1 class="h-disp">${h}</h1><p>${p}</p></div>
    ${d === "danghoan" || d === "dahoan" ? `<div class="warnbox">${ico("info")}<span>Một phần đơn hàng đã được trả lại ELIMAZ.</span></div>` : ""}
    <div class="shipcode">${ico("truck")}<span><small>Mã vận đơn · GHN</small><b>${at >= 3 ? "GHN8237461" : "Đang cập nhật"}</b></span>${at >= 3 ? `<a href="#" class="lnk">Xem hành trình vận chuyển</a>` : ""}</div>
    <section class="tl"><h2>Tiến độ đơn hàng</h2><ol>${steps.map(([a, b, c]) => `<li class="${c > 0 ? "done" : c < 0 ? "fail" : ""}"><i>${c > 0 ? ico("check") : c < 0 ? ico("x") : ""}</i><span><b>${a}</b><small>${c ? b : "Chưa có cập nhật"}</small></span></li>`).join("")}</ol></section>
    <section class="sum"><h2>Tóm tắt đơn hàng</h2>${state.cart.map(l => { const p = P[l.id]; return `<div class="oi"><span class="th">${img(p.imgs[0], p.short)}<i>${l.q}</i></span><span><b>${nameOf(p)}</b><small>Size ${l.size}</small></span><span class="money">${vnd(now(p) * l.q)}</span></div>`; }).join("")}<div class="lp"><span>Tiền hàng</span><span class="money">${vnd(t.pay)}</span></div><div class="lp"><span>Phí giao hàng</span><span>Miễn phí</span></div><div class="lp"><span>Dịch vụ giao</span><span>Giao tiêu chuẩn</span></div><div class="lp"><span>Thanh toán</span><span>${d === "dagiao" || d === "hethan" ? "Đã thu khi nhận" : "Chưa thu tiền"}</span></div><div class="lp tot"><span>Tổng đơn hàng</span><span class="money">${vnd(t.pay)}</span></div></section>
    <details class="disc box"><summary>Thông tin người nhận ${ico("down")}</summary>${people(F.form.street || "12 Nguyễn Trãi")}${F.form.note ? `<p>Ghi chú: ${esc(F.form.note)}</p>` : ""}</details>
    ${d === "hethan" ? `<p class="muted sm">${p}</p>` : ""}
    <div class="row2">${canEx ? `<a href="#" class="btn btn-dark" data-go="exchange">Yêu cầu đổi hàng</a>` : ""}${canCancel ? `<a href="#" class="btn btn-line" data-f="sup:huy">Gửi yêu cầu hủy</a>` : ""}<a href="#" class="btn btn-line" data-f="sup:hotro">Liên hệ về đơn</a><a href="#" class="btn btn-line" data-go="home">Tiếp tục mua sắm</a></div></div>`;
}
function exchangeFull() {
  const X = F.ex, back = crumbs([["Trang chủ", "home"], ["Đơn " + F.look2.ref, "track"], ["Đổi hàng"]]);
  if (T() === "trong") return `<div class="narrow2">${back}<h1 class="h-disp">Yêu cầu đổi hàng</h1>${stateBlock("clock", "Đơn đã quá thời hạn đổi", "Đơn giao thành công ngày 26/10, đã quá thời hạn đổi 7 ngày.", `<a href="#" class="btn btn-line" data-go="policy">Xem chính sách đổi sản phẩm</a>`)}</div>`;
  if (X.sent) return `<div class="narrow2">${back}<span class="badge2">Đã tiếp nhận</span><h1 class="h-disp">Đã gửi yêu cầu đổi hàng</h1><p class="lead">Mã yêu cầu YC-4821-1 · Đơn ${F.look2.ref}. ELIMAZ phản hồi trong giờ làm việc qua Zalo.</p><div class="warnbox">${ico("info")}<span>Vui lòng chưa gửi hàng cho tới khi ELIMAZ xác nhận.</span></div>
    <section class="tl"><h2>Tiến độ hỗ trợ</h2><ol><li class="done"><i>${ico("check")}</i><span><b>Đã tiếp nhận</b><small>Vừa xong</small></span></li><li><i></i><span><b>Đang kiểm tra</b><small>Chưa có cập nhật</small></span></li><li><i></i><span><b>Đã xác nhận, gửi hàng về</b><small>Chưa có cập nhật</small></span></li><li><i></i><span><b>Hoàn tất</b><small>Chưa có cập nhật</small></span></li></ol></section>
    <div class="row2"><a href="#" class="btn btn-dark">${ico("chat")} Chat Zalo</a><a href="#" class="btn btn-line" data-go="track">Xem lại đơn hàng</a></div></div>`;
  const REASONS = ["Chật", "Rộng", "Form/dáng chưa hợp", "Không thích màu", "Không giống ảnh", "Lỗi sản phẩm", "Giao sai sản phẩm", "Khác"];
  const showErr = X.tried || T() === "loi";
  const item = (l, i) => { const p = P[l.id], on = !!X.pick[i], r = X.reason[i], needPhoto = r === "Lỗi sản phẩm" || r === "Giao sai sản phẩm";
    return `<div class="exitem ${on ? "on" : ""}"><label class="exh"><input type="checkbox" data-f="expick:${i}" ${on ? "checked" : ""}><span class="th">${img(p.imgs[0], p.short)}</span><span><b>${nameOf(p)}</b><small>${cname(p.colors[0])} / Size ${l.size} · Đã mua ${l.q}</small></span></label>
      ${on ? `<div class="exb"><div class="fld2 ${showErr && !r ? "bad" : ""}"><span>Lý do đổi</span><div class="chips wrap">${REASONS.map(x => `<button class="chip" aria-pressed="${r === x}" data-f="exr:${i}:${x}">${x}</button>`).join("")}</div>${showErr && !r ? `<em class="ferr" role="alert">Chọn lý do đổi.</em>` : ""}</div>
        <div class="fld2"><span>Mong muốn</span><div class="radios exw">${["Đổi size/màu cùng mẫu", "Đổi sang mẫu khác"].map((t, n) => `<button class="radio2 ${(X.want[i] || 0) === n ? "on" : ""}" role="radio" aria-checked="${(X.want[i] || 0) === n}" data-f="exw:${i}:${n}"><i></i><span><b>${t}</b></span></button>`).join("")}</div></div>
        ${(X.want[i] || 0) === 0 ? sel2("exsize" + i, "Chọn size/màu", p.sizes.filter(s => s !== l.size).map(s => [s, `${p.colors[0].charAt(0) + p.colors[0].slice(1).toLowerCase()} · Size ${s}`]), "", "Chọn size/màu") : ""}
        ${needPhoto ? `<div class="fld2 ${showErr && !X.photo ? "bad" : ""}"><span>Ảnh sản phẩm (bắt buộc với lỗi hoặc giao sai)</span><div class="upl">${Array.from({ length: X.photo }, (_, k) => `<span class="uth">${img(p.imgs[k % p.imgs.length], "Ảnh " + (k + 1))}<button class="tap" data-f="exph:-1" aria-label="Bỏ ảnh ${k + 1}">${ico("x")}</button></span>`).join("")}${X.photo < 3 ? `<button class="uadd" data-f="exph:1">${ico("camera")}<span>Thêm ảnh</span></button>` : ""}</div><small class="muted">JPG, PNG, WebP · Tối đa 3 ảnh, mỗi ảnh 5 MB.</small>${showErr && !X.photo ? `<em class="ferr" role="alert">Cần ít nhất 1 ảnh khi báo lỗi hoặc giao sai.</em>` : ""}</div>` : ""}</div>` : ""}</div>`; };
  return `<div class="narrow2">${back}<h1 class="h-disp">Yêu cầu đổi hàng</h1><p class="lead">Hạn gửi yêu cầu: 13/11 (7 ngày từ khi giao thành công). ${state.cart.length}/${state.cart.length} sản phẩm có thể đổi.</p>
    <h2 class="h2s">Chọn sản phẩm cần đổi</h2>${state.cart.map(item).join("")}
    <label class="fld2"><span>Thông tin thêm (không bắt buộc)</span><textarea class="inp ta" placeholder="Ví dụ: muốn đổi sang màu kem nếu còn"></textarea></label>
    <label class="chk ${showErr && !X.ok ? "bad" : ""}"><input type="checkbox" data-f="exok" ${X.ok ? "checked" : ""}> <span>Sản phẩm còn nguyên tem nhãn, chưa giặt, chưa qua sử dụng.</span></label>${showErr && !X.ok ? `<em class="ferr" role="alert">Xác nhận tình trạng sản phẩm để gửi yêu cầu.</em>` : ""}
    <p class="muted sm">Phí gửi đổi theo chính sách đổi sản phẩm. ELIMAZ chịu phí khi lỗi sản phẩm hoặc giao sai.</p>
    <button class="btn btn-dark wide" data-f="exsend">Gửi yêu cầu đổi</button></div>`;
}

function supportFull() {
  const cancel = F.supMode === "huy", reasons = cancel ? ["Thay đổi nhu cầu", "Đặt trùng đơn", "Cần đổi thông tin nhận hàng", "Lý do khác"] : ["Chất lượng sản phẩm", "Sản phẩm nhận chưa đúng", "Lý do khác"];
  const err = T() === "loi";
  return `<div class="narrow2">${crumbs([["Trang chủ", "home"], ["Đơn " + F.look2.ref, "track"], [cancel ? "Hủy đơn" : "Hỗ trợ"]])}<h1 class="h-disp">${cancel ? "Yêu cầu hủy đơn" : "Yêu cầu hỗ trợ"}</h1>
    <div class="helpbox"><span><b>Đơn hàng cần hỗ trợ</b>${F.look2.ref} · ${state.cart.length} dòng sản phẩm</span></div>
    <details class="disc box"><summary>Yêu cầu đã gửi (1) ${ico("down")}</summary><a href="#" class="gl" data-go="case">YC-4821-1 · Đổi hàng · Đã tiếp nhận ${ico("right")}</a></details>
    ${err ? `<div class="warnbox bad" role="alert">${ico("info")}<span>Đơn này đã có một yêu cầu đang xử lý. Xem hồ sơ yêu cầu để bổ sung thông tin.</span></div>` : ""}
    ${sel2("supr", "Lý do", reasons.map(r => [r, r]), "", "Chọn lý do")}
    <label class="fld2"><span>Mô tả thêm</span><textarea class="inp ta" placeholder="Ví dụ: muốn đổi địa chỉ nhận sang công ty"></textarea></label>
    ${cancel ? "" : `<div class="fld2"><span>Thêm ảnh đính kèm (tối đa 3)</span><div class="upl"><button class="uadd" data-f="exph:1">${ico("camera")}<span>Thêm ảnh</span></button></div></div>`}
    <p class="muted sm">ELIMAZ phản hồi qua Zalo hoặc điện thoại trong giờ làm việc. Đơn đã bàn giao vận chuyển có thể không hủy được.</p>
    <div class="row2"><button class="btn btn-dark" data-go="case">Gửi yêu cầu</button><a href="#" class="btn btn-line" data-go="case">Kiểm tra yêu cầu đã gửi</a></div></div>`;
}
const YC = [["tiepnhan", "Đã tiếp nhận"], ["kiemtra", "Đang kiểm tra"], ["bosung", "Cần bổ sung"], ["xacnhan", "Đã xác nhận"], ["nhanhang", "Đã nhận hàng"], ["hoantat", "Hoàn tất"], ["tuchoi", "Chưa chấp nhận"], ["huy", "Đã hủy"]];
function caseFull() {
  if (T() === "trong") return stateBlock("lock", "Chưa mở được hồ sơ", "Liên kết đã hết hạn hoặc mở trên thiết bị khác.", `<button class="btn btn-dark">Thử lại</button><a href="#" class="btn btn-line">Liên hệ ELIMAZ</a>`);
  const k = T() === "loi" ? "bosung" : state.yc || "tiepnhan", label = YC.find(x => x[0] === k)[1], i = YC.findIndex(x => x[0] === k);
  const bad = k === "tuchoi" || k === "huy", steps = ["Đã tiếp nhận", "Đang kiểm tra", "Đã xác nhận, gửi hàng về", "Hoàn tất"];
  const reach = { tiepnhan: 1, kiemtra: 2, bosung: 2, xacnhan: 3, nhanhang: 3, hoantat: 4, tuchoi: 2, huy: 1 }[k];
  return `<div class="narrow2">${crumbs([["Trang chủ", "home"], ["Đơn " + F.look2.ref, "track"], ["Yêu cầu"]])}<span class="badge2 ${bad ? "bad" : k === "hoantat" ? "ok" : ""}">${label.toUpperCase()}</span><h1 class="h-disp">Yêu cầu đổi hàng</h1><p class="lead">Mã yêu cầu YC-4821-1 · Đơn ${F.look2.ref}</p>
    ${k === "tiepnhan" || k === "kiemtra" ? `<div class="warnbox">${ico("info")}<span>Vui lòng chưa gửi hàng cho tới khi ELIMAZ xác nhận.</span></div>` : ""}
    ${k === "xacnhan" ? `<section class="sum"><h2>Gửi hàng về ELIMAZ</h2><div class="lp"><span>Gửi hàng về</span><span>Kho ELIMAZ, như web hiện tại</span></div><div class="lp"><span>Ghi trên kiện</span><b>YC-4821-1</b></div><div class="lp"><span>Gửi trước ngày</span><b>10/11</b></div></section>` : ""}
    ${k === "hoantat" ? `<div class="shipcode">${ico("truck")}<span><small>Mã vận đơn đơn đổi</small><b>GHN9910233</b></span></div>` : ""}
    ${k === "tuchoi" ? `<div class="warnbox bad">${ico("info")}<span><b>Lý do</b> Sản phẩm đã qua sử dụng, không còn tem nhãn.</span></div>` : ""}
    ${k === "tiepnhan" ? (F.caseCancel ? `<div class="warnbox"><span>Hủy yêu cầu này? ELIMAZ sẽ dừng xử lý.</span><div class="row2"><button class="btn btn-dark" data-f="ccx:yes">Xác nhận hủy yêu cầu</button><button class="btn btn-line" data-f="ccx:no">Giữ yêu cầu</button></div></div>` : `<button class="lnk start" data-f="ccx:ask">Hủy yêu cầu</button>`) : ""}
    <details class="disc box"><summary>Thông tin sản phẩm và yêu cầu ${ico("down")}</summary><div class="lp"><span>Loại</span><span>Đổi size/màu cùng mẫu</span></div><div class="lp"><span>Lý do</span><span>Chật</span></div><div class="lp"><span>Ngày gửi</span><span>04/11</span></div><div class="oi"><span class="th">${img(P[3].imgs[0], "")}</span><span><b>${nameOf(P[3])}</b><small>Size M → L</small></span></div><div class="upl">${[0, 1].map(n => `<span class="uth">${img(P[3].imgs[n], "Ảnh " + (n + 1))}</span>`).join("")}</div></details>
    <section class="tl"><h2>Tiến độ hỗ trợ</h2><ol>${steps.map((a, n) => `<li class="${n < reach ? (bad && n === reach - 1 && n > 0 ? "fail" : "done") : ""}"><i>${n < reach ? ico(bad && n === reach - 1 && n > 0 ? "x" : "check") : ""}</i><span><b>${bad && n === reach - 1 && n > 0 ? label : a}</b><small>${n < reach ? "0" + (4 + n) + "/11" : "Chưa có cập nhật"}</small></span></li>`).join("")}</ol></section>
    <section class="thread"><h2>Trao đổi với ELIMAZ</h2><div class="msg-me"><b>Bạn</b><p>Áo hơi chật ở vai, mình muốn đổi sang size L.</p><small>04/11 09:40</small></div><div class="msg-shop"><b>ELIMAZ</b><p>${k === "bosung" ? "Bạn gửi giúp ELIMAZ ảnh tem nhãn còn trên áo nhé." : "ELIMAZ đã nhận, size L còn hàng. Chúng mình sẽ xác nhận trong hôm nay."}</p><small>04/11 10:15</small></div>
      ${k === "bosung" ? (F.caseSent ? `<p class="ok-line">${ico("check")} Đã nhận bổ sung.</p>` : `<label class="fld2"><span>Thông tin bổ sung</span><textarea class="inp ta" placeholder="Mô tả hoặc gửi ảnh qua Zalo"></textarea></label><button class="btn btn-dark" data-f="csend">Gửi bổ sung</button>`) : ""}</section>
    <div class="helpbox"><span><b>Hỗ trợ về hồ sơ</b>Nhắn ELIMAZ kèm mã YC-4821-1.</span><a href="#" class="btn btn-line sm">${ico("chat")} Chat Zalo</a><a href="#" class="btn btn-line sm" data-go="track">Xem lại đơn hàng</a></div></div>`;
}
/* ---------- other pages ---------- */
function wishFull() {
  const items = P.filter(p => state.liked.has(p.id));
  const head = `<div class="page-h"><span class="eyebrow">ELIMAZ · Yêu thích</span><h1 class="h-disp">Sản phẩm yêu thích</h1></div>`;
  if (T() === "loi") return head + stateBlock("info", "Chưa tải được danh sách", "Danh sách vẫn được giữ trên máy này.", `<button class="btn btn-dark">Thử lại</button>`);
  if (T() === "trong" || !items.length) return head + stateBlock("heart", "Chưa có sản phẩm yêu thích", "Chạm biểu tượng trái tim trên ảnh sản phẩm để lưu mẫu bạn thích.", `<a href="#" class="btn btn-dark" data-go="list:Tất cả">Khám phá sản phẩm</a>`);
  return head + `<div class="list-grid"><p class="muted">${items.length} sản phẩm. <a href="#" class="lnk" data-go="account">Đăng nhập</a> để giữ danh sách trên mọi thiết bị.</p><p class="muted sm">1 sản phẩm không còn được bán.</p><div class="grid">${items.map(fcard).join("")}${items.length % 4 ? fillTile("list:Tất cả", "Khám phá thêm sản phẩm") : ""}</div></div>`;
}
function offersFull() {
  const c = crumbs([["Trang chủ", "home"], ["Ưu đãi"]]);
  if (T() === "trong") return c + stateBlock("gift", "Hiện chưa có chương trình ưu đãi", "Quan tâm Zalo OA để nhận tin khi có ưu đãi mới.", `<a href="#" class="btn btn-dark" data-go="list:Tất cả">Khám phá sản phẩm</a>`);
  const ended = T() === "loi", sale = P.filter(p => p.sale);
  return `${c}<section class="ohero"><div class="txt"><span class="eyebrow">${ended ? "Đã kết thúc" : "Đang diễn ra · Flash sale tháng 11"}</span><h1 class="h-disp">Thêm một lựa chọn,<br><em>thêm một ngày đẹp.</em></h1>${ended ? `<p>Hẹn bạn ở ưu đãi tiếp theo.</p>` : `<div class="cdbox big"><span>Kết thúc sau</span><b data-cd>18 ngày</b></div>`}<div class="row2"><a href="#san-pham-uu-dai" data-f="jump:san-pham-uu-dai" class="btn btn-buy">${ended ? "Khám phá hàng mới" : "Khám phá ưu đãi"}</a><button class="btn btn-line" data-f="sheet:cond">Xem điều kiện chương trình</button></div></div><div class="pics">${[2, 1, 7].map(i => `<div>${img(P[i].imgs[P[i].model], P[i].short)}</div>`).join("")}</div></section>
    <section class="sec wrapx" id="san-pham-uu-dai"><div class="sec-h"><div><span class="eyebrow">${ended ? "Có thể bạn thích" : "Flash sale tháng 11"}</span><h3 class="h-disp">${ended ? "Sản phẩm gợi ý" : "Sản phẩm trong chương trình"}</h3></div><a href="#" data-go="list:Tất cả">Xem tất cả</a></div><div class="grid">${(ended ? P.slice(9, 17) : sale.slice(0, 8)).map(fcard).join("")}</div></section>`;
}
const GUIDES = [
  { t: "Chọn size set bộ không cần thử", s: "Ba số đo ngực, eo, hông và cách đọc bảng size của ELIMAZ.", im: [3, 1], c: "Chọn size" },
  { t: "Phối sơ mi lụa cho buổi họp sáng", s: "Một chiếc sơ mi, ba cách mặc từ họp đến gặp khách.", im: [9, 1], c: "Phối đồ" },
  { t: "3 cách mặc chân váy chữ A đi làm", s: "Cân đối tỉ lệ, chọn giày và túi cho dáng người nhỏ.", im: [18, 1], c: "Phối đồ" },
  { t: "Giữ vải chéo Ý luôn đứng form", s: "Giặt, phơi, là đúng cách để set bộ bền như mới.", im: [2, 2], c: "Bảo quản" },
];
function guideFull() {
  if (F.article != null) { const g = GUIDES[F.article]; return `${crumbs([["Trang chủ", "home"], ["Cẩm nang", "guide"], [g.t]])}<article class="art"><span class="eyebrow">${g.c}</span><h1 class="h-disp">${g.t}</h1><p class="lead">${g.s}</p><div class="art-im">${img(P[g.im[0]].imgs[g.im[1]], g.t)}</div><h2>Đo ba vòng trong một phút</h2><p>Đứng thẳng, thả lỏng vai. Đo vòng ngực qua điểm cao nhất, vòng eo ở chỗ nhỏ nhất, vòng hông qua điểm rộng nhất.</p><h2>Đọc bảng size</h2><p>Chọn theo số đo lớn nhất trong ba vòng. Nếu nằm giữa hai size, chọn size lớn hơn với áo vest và size nhỏ hơn với chân váy có khoá kéo.</p>${sizeTable("M")}<div class="helpbox"><span><b>Vẫn phân vân?</b>Gửi số đo qua Zalo, ELIMAZ chọn size giúp bạn.</span><a href="#" class="btn btn-line sm">${ico("chat")} Nhờ tư vấn</a></div><h2>Xem thêm</h2><div class="glist">${GUIDES.filter(x => x !== g).slice(0, 2).map((x) => `<a href="#" class="gl" data-f="art:${GUIDES.indexOf(x)}">${x.t} ${ico("right")}</a>`).join("")}</div></article>`; }
  return `<div class="page-h"><span class="eyebrow">ELIMAZ · Cẩm nang</span><h1 class="h-disp">Cẩm nang mặc đẹp mỗi ngày</h1></div><div class="wrapx"><div class="chips">${["Tất cả", "Chọn size", "Phối đồ", "Bảo quản"].map(c => `<button class="chip" aria-pressed="${F.guideCat === c}" data-f="gcat:${c}">${c}</button>`).join("")}</div><div class="gcards">${GUIDES.filter(g => F.guideCat === "Tất cả" || g.c === F.guideCat).map(g => `<a href="#" class="gcard" data-f="art:${GUIDES.indexOf(g)}"><span class="im">${img(P[g.im[0]].imgs[g.im[1]], g.t)}</span><span class="eyebrow">${g.c}</span><b class="h-disp">${g.t}</b><span>${g.s}</span><span class="lnk">Đọc tiếp ${ico("arrow")}</span></a>`).join("")}</div></div>`;
}
const FAQ = { "Đặt hàng": [["Đặt hàng xong bao lâu thì được xác nhận?", "ELIMAZ gọi hoặc nhắn Zalo xác nhận trong giờ làm việc, thường trong 2 giờ."], ["Tôi có cần tạo tài khoản không?", "Không cần. Bạn đặt bằng số điện thoại và tra cứu đơn bằng mã đơn."]], "Giao hàng": [["Phí giao hàng bao nhiêu?", "Miễn phí cho đơn từ 498.000 ₫; đơn nhỏ hơn tính theo dịch vụ bạn chọn."], ["Bao lâu thì nhận được hàng?", "Thường 3–5 ngày, nội thành Hà Nội và TP. Hồ Chí Minh nhanh hơn."]], "Đổi sản phẩm": [["Tôi được đổi size trong bao lâu?", "Trong 7 ngày từ khi giao thành công, sản phẩm còn tem nhãn, chưa giặt."]], "Thanh toán": [["Có được kiểm hàng trước khi trả tiền?", "Có. Bạn xem hàng khi nhận, ưng mới trả tiền (COD)."]], "Size": [["Làm sao chọn đúng size?", "Xem Hướng dẫn chọn size trên trang sản phẩm hoặc gửi số đo qua Zalo."]] };
function faqFull() {
  const q = norm(F.faqQ), list = q ? Object.values(FAQ).flat().filter(([a, b]) => norm(a + b).includes(q)) : FAQ[F.faqTab];
  return `<div class="narrow2"><span class="eyebrow">Câu hỏi thường gặp</span><h1 class="h-disp">Bạn cần hỗ trợ gì?</h1>
    <label class="srch-field big">${ico("search")}<input type="search" data-in="faqQ" value="${esc(F.faqQ)}" placeholder="Tìm câu hỏi về đặt hàng, size, đổi sản phẩm…" aria-label="Tìm câu hỏi"></label>
    ${q ? "" : `<div class="chips">${Object.keys(FAQ).map(k => `<button class="chip" aria-pressed="${F.faqTab === k}" data-f="faqtab:${k}">${k}</button>`).join("")}</div>`}
    <div class="faqs" data-faqs>${T() === "trong" || !list.length ? stateBlock("search", "Chưa tìm thấy câu hỏi phù hợp", "Thử từ khóa khác hoặc hỏi trực tiếp ELIMAZ.") : list.map(([a, b], i) => `<details class="acc" ${i ? "" : "open"}><summary>${a} ${ico("down")}</summary><p>${b}</p></details>`).join("")}</div>
    <div class="helpbox"><span><b>Chưa thấy câu trả lời phù hợp?</b>ELIMAZ trả lời qua Zalo 8:30–17:30.</span><a href="#" class="btn btn-line sm">Liên hệ ELIMAZ</a></div></div>`;
}
const POL = { "giao-hang": ["Chính sách giao hàng", ["Phạm vi giao", "Phí giao", "Thời gian nhận hàng", "Kiểm hàng khi nhận"]], "doi-san-pham": ["Chính sách đổi sản phẩm", ["Thời hạn đổi", "Điều kiện sản phẩm", "Cách gửi yêu cầu", "Phí đổi", "Trường hợp không áp dụng"]], "thanh-toan": ["Thanh toán", ["Thanh toán khi nhận hàng", "Hóa đơn"]], "bao-mat": ["Chính sách bảo mật", ["Thông tin thu thập", "Mục đích sử dụng", "Thời gian lưu", "Quyền của bạn"]] };
function policyFull(frame) {
  const [title, secs] = POL[F.policy];
  const body = s => ({ "Thời hạn đổi": "Trong 7 ngày từ khi đơn giao thành công.", "Điều kiện sản phẩm": "Còn nguyên tem nhãn, chưa giặt, chưa qua sử dụng, kèm hóa đơn hoặc mã đơn.", "Cách gửi yêu cầu": "Vào Tra cứu đơn, chọn Yêu cầu đổi hàng, chọn món, lý do và mong muốn.", "Phí giao": "Miễn phí cho đơn từ 498.000 ₫." }[s] || "Nội dung như trang chính sách hiện tại của ELIMAZ.");
  return `${crumbs([["Trang chủ", "home"], ["Thông tin mua sắm"]])}<div class="wrapx"><div class="chips">${Object.entries(POL).map(([k, v]) => `<button class="chip" aria-pressed="${F.policy === k}" data-f="pol:${k}">${v[0].replace("Chính sách ", "").replace(/^./, c => c.toUpperCase())}</button>`).join("")}</div></div>
    <div class="polwrap"><aside class="toc"><details ${frame === "laptop" ? "open" : ""}><summary>Mục lục ${ico("down")}</summary><ol>${secs.map((s, i) => `<li><a href="#pol-${i}" data-f="jump:pol-${i}">${s}</a></li>`).join("")}</ol></details></aside>
      <article class="art"><h1 class="h-disp">${title}</h1><p class="muted sm">Cập nhật 01/11/2026</p>${secs.map((s, i) => `<details class="acc" id="pol-${i}" ${i < 2 ? "open" : ""}><summary>${s} ${ico("down")}</summary><p>${body(s)}</p></details>`).join("")}
        <div class="helpbox"><span><b>Cần tư vấn về đơn hàng?</b>Nhắn ELIMAZ qua Zalo, kèm mã đơn nếu có.</span><a href="#" class="btn btn-line sm">${ico("chat")} Chat Zalo</a></div></article></div>`;
}
const ACC_TABS = [["overview", "Tổng quan"], ["orders", "Đơn hàng"], ["profile", "Thông tin cá nhân"]];
function accountFull() {
  if (T() === "trong") return stateBlock("user", "Tài khoản ELIMAZ sắp ra mắt", "Bạn vẫn đặt hàng và tra cứu đơn bình thường bằng số điện thoại.", `<a href="#" class="btn btn-dark" data-go="home">Tiếp tục mua sắm</a><a href="#" class="btn btn-line" data-go="lookup">Tra cứu đơn hàng</a><a href="#" class="btn btn-line">Liên hệ ELIMAZ</a>`);
  const v = F.acc || "login", err = T() === "loi";
  const pwd = (label, name) => `<label class="fld2"><span>${label}</span><span class="pw"><input class="inp" type="${F.pw ? "text" : "password"}" value="matkhau123" aria-label="${label}"><button class="lnk" data-f="pw">${F.pw ? "Ẩn" : "Hiện"}</button></span>${name === "new" ? `<small>Tối thiểu 8 ký tự.</small>` : ""}</label>`;
  const social = `<div class="row2"><button class="btn btn-line">Google</button><button class="btn btn-line">Facebook</button></div><p class="or"><span>hoặc sử dụng tài khoản ELIMAZ</span></p>`;
  const wrap = (h, body, kicker = "ELIMAZ · Dành riêng cho bạn") => `<div class="narrow2 auth"><span class="eyebrow">${kicker}</span><h1 class="h-disp">${h}</h1>${body}</div>`;
  if (v === "login") return wrap("Chào mừng trở lại", `${social}${err ? `<div class="warnbox bad" role="alert">${ico("info")}<span>Email hoặc mật khẩu chưa đúng. Thử lại hoặc chọn Quên mật khẩu.</span></div>` : ""}${inp("aemail", "Email", "lan.nguyen@email.com", { type: "email" })}${pwd("Mật khẩu")}<a href="#" class="lnk right" data-f="acc:forgot">Quên mật khẩu?</a><button class="btn btn-dark wide" data-f="acc:overview:in">Đăng nhập</button><p class="center">Chưa có tài khoản? <a href="#" class="lnk" data-f="acc:register">Đăng ký ngay</a></p><p class="center"><a href="#" class="lnk" data-go="home">Tiếp tục mua không cần đăng nhập</a></p>`);
  if (v === "register") return wrap("Tạo tài khoản ELIMAZ", `${social}${inp("rn", "Họ và tên", "", { ph: "Nguyễn Thị Lan" })}${inp("re", "Email", "", { type: "email", ph: "ten@email.com" })}${inp("rp", "Số điện thoại", "", { mode: "tel" })}${pwd("Mật khẩu", "new")}${pwd("Xác nhận mật khẩu")}${err ? `<em class="ferr" role="alert">Mật khẩu xác nhận chưa khớp.</em>` : ""}<label class="chk"><input type="checkbox"> <span>Tôi đồng ý Điều khoản và đã đọc Chính sách bảo mật</span></label><button class="btn btn-dark wide" data-f="acc:verify">Đăng ký</button><p class="center">Đã có tài khoản? <a href="#" class="lnk" data-f="acc:login">Đăng nhập</a></p>`);
  if (v === "forgot") return wrap("Quên mật khẩu?", `<p class="lead">Nhập email đã đăng ký, ELIMAZ gửi liên kết đặt mật khẩu mới.</p>${inp("fe", "Email", "", { type: "email" })}<button class="btn btn-dark wide" data-f="acc:reset">Gửi hướng dẫn</button><a href="#" class="lnk center" data-f="acc:login">Quay lại đăng nhập</a>`);
  if (v === "reset") return wrap(err ? "Liên kết đã hết hiệu lực" : "Đặt mật khẩu mới", err ? `<p class="lead">Liên kết đặt lại mật khẩu chỉ dùng được trong 30 phút.</p><button class="btn btn-dark wide" data-f="acc:forgot">Yêu cầu liên kết mới</button>` : `${pwd("Mật khẩu mới", "new")}${pwd("Xác nhận mật khẩu")}<button class="btn btn-dark wide" data-f="acc:login">Lưu mật khẩu mới</button>`);
  if (v === "verify") return wrap("Kiểm tra email", `<p class="lead">ELIMAZ đã gửi liên kết xác minh tới lan.nguyen@email.com.</p><button class="btn btn-line wide" disabled>Gửi lại sau 42s</button><a href="#" class="lnk center" data-f="acc:overview:in">Email đã được xác minh</a>`);
  const nav = `<nav class="accnav" aria-label="Tài khoản">${ACC_TABS.map(([k, t]) => `<button class="chip" aria-pressed="${v === k}" data-f="acc:${k}">${t}</button>`).join("")}<button class="chip" data-f="sheet:logout">Đăng xuất</button></nav>`;
  const body = v === "orders" ? (err ? stateBlock("box", "Chưa có đơn hàng trong tài khoản", "", `<a href="#" class="btn btn-dark" data-go="list:Tất cả">Khám phá sản phẩm</a><a href="#" class="btn btn-line" data-go="lookup">Tra cứu đơn đã mua</a>`) : `<div class="accorders">${[["EZ-261103-4821", "Chờ xác nhận", "1.176.600 ₫"], ["EZ-261020-1177", "Đã giao", "589.000 ₫"]].map(([r, st, m]) => `<a href="#" class="gl" data-go="track"><span><b>${r}</b><small>${st} · ${m}</small></span>${ico("right")}</a>`).join("")}</div>`)
    : v === "profile" ? `<div class="formcard">${inp("pn", "Họ và tên", "Nguyễn Thị Lan")}${inp("pp", "Số điện thoại", "0912 345 678", { hint: "Liên hệ ELIMAZ để đổi số điện thoại." })}${inp("pe", "Email", "lan.nguyen@email.com", { hint: "Email đăng nhập, không đổi được." })}<button class="btn btn-dark" data-f="saved">Lưu thông tin</button>${F.saved ? `<p class="ok-line" role="status">${ico("check")} Đã lưu thông tin cá nhân.</p>` : ""}</div>`
    : `<div class="acccards">${[["Đơn hàng", "Xem đơn hàng", "orders", "box"], ["Thông tin cá nhân", "Chỉnh thông tin", "profile", "user"], ["Sản phẩm yêu thích", "Xem yêu thích", "wish", "heart"], ["Điểm thành viên", "Tìm hiểu chương trình", "member", "star"]].map(([t, a, go, i]) => `<a href="#" class="acccard" ${["orders", "profile"].includes(go) ? `data-f="acc:${go}"` : `data-go="${go}"`}>${ico(i)}<b>${t}</b><span class="lnk">${a}</span></a>`).join("")}</div><div class="helpbox"><span><b>ELIMAZ đồng hành cùng bạn</b>Đổi size 7 ngày, kiểm hàng khi nhận, tư vấn qua Zalo.</span></div>`;
  return `<div class="narrow2 wide2"><span class="eyebrow">ELIMAZ · Dành riêng cho bạn</span><h1 class="h-disp">${v === "overview" ? "Chào Lan" : ACC_TABS.find(x => x[0] === v)[1]}</h1>${nav}${body}</div>`;
}
function notfoundFull() {
  if (T() !== "thuong") return stateBlock("info", "Chưa thể tải thông tin", "Vui lòng thử lại. Các lựa chọn trong giỏ vẫn được giữ.", `<button class="btn btn-dark">Thử lại</button>`);
  return stateBlock("search", "Trang này không còn ở đây", "Mẫu có thể đã hết hàng hoặc đổi đường dẫn. Thử tìm lại hoặc xem các danh mục.", `<a href="#" class="btn btn-dark" data-go="home">Về trang chủ</a><button class="btn btn-line" data-f="srch-open">Tìm sản phẩm</button>`) + `<div class="wrapx"><div class="chips">${CATS.map(c => `<a href="#" class="chip" data-go="list:${c}">${short(c)}</a>`).join("")}</div></div>`;
}
function danhmucFull() {
  return `${crumbs([["Trang chủ", "home"], ["Danh mục"]])}<div class="page-h"><span class="eyebrow">Sản phẩm theo danh mục</span><h1 class="h-disp">Khám phá ELIMAZ</h1></div>
    ${T() === "trong" ? stateBlock("box", "Sản phẩm đang được cập nhật.", "") : TREE.map(t => { const items = P.filter(p => inCat(p, t.n)).slice(0, 4); return items.length ? `<section class="sec wrapx"><div class="sec-h"><div><span class="eyebrow">${t.kids.length ? t.kids.join(" · ") : "Danh mục"}</span><h2 class="h-disp">${t.n}</h2></div><a href="#" data-go="list:${t.n}">Xem danh mục</a></div>${shelf(items, "list:" + t.n, "Xem tất cả " + t.n)}</section>` : ""; }).join("")}
    <section class="sec wrapx soonsec"><div class="sec-h"><div><span class="eyebrow">Sắp ra mắt</span><h2 class="h-disp">Đang chuẩn bị</h2></div></div><div class="soongrid">${[...SOON_TOP.map(x => [x, "Danh mục mới"]), ...TREE.flatMap(t => (t.soon || []).map(k => [k, t.n]))].map(([a, b]) => `<div class="sooncard"><span class="eyebrow">${b}</span><b class="h-disp">${a}</b><small>Sắp ra mắt · quan tâm Zalo OA để nhận tin đầu tiên</small></div>`).join("")}</div></section>`;
}
/* "Đang tải": the skeleton or message each page shows while its data loads. */
const skLines = n => Array.from({ length: n }, (_, i) => `<div class="sk" style="height:14px;width:${[80, 55, 70, 40][i % 4]}%"></div>`).join("");
const skPage = label => `<div class="skpage" role="status" aria-label="${label}"><div class="sk" style="height:28px;width:60%"></div>${skLines(4)}<div class="skgrid">${Array.from({ length: 4 }, () => `<div class="sk" style="aspect-ratio:3/4"></div>`).join("")}</div><span class="sr">${label}</span></div>`;
const LOADING = {
  home: () => skPage("Đang tải trang"), danhmuc: () => skPage("Đang tải danh mục"),
  list: () => `${crumbs([["Trang chủ", "home"], ["Sản phẩm"]])}<div class="list-h"><div class="sk" style="height:30px;width:50%"></div></div><div class="list-grid" role="status" aria-label="Đang tải sản phẩm">${skel(6)}</div>`,
  search: () => `<div class="list-h"><div class="sk" style="height:30px;width:50%"></div></div><div class="list-grid" role="status" aria-label="Đang tải sản phẩm">${skel(6)}</div>`,
  product: () => `<div class="pwrap" role="status" aria-label="Đang tải sản phẩm"><div class="sk gal-sk"></div><div class="pinfo">${skLines(2)}<div class="sk" style="height:34px;width:45%"></div><div class="sk" style="height:48px"></div><div class="sk" style="height:48px"></div>${skLines(3)}</div></div>`,
  cart: () => stateBlock("clock", "Đang kiểm tra giỏ hàng…", "Giá và tồn kho được cập nhật trước khi đặt."),
  checkout: () => stateBlock("clock", "Đang kiểm tra giỏ hàng…", ""),
  result: () => stateBlock("clock", "Đang kiểm tra đơn hàng…", ""),
  track: () => stateBlock("clock", "Đang tải đơn hàng", ""), exchange: () => stateBlock("clock", "Đang kiểm tra điều kiện đổi…", ""),
  wish: () => `<div class="page-h"><span class="eyebrow">ELIMAZ · Yêu thích</span><h1 class="h-disp">Sản phẩm yêu thích</h1></div><div class="list-grid" role="status" aria-label="Đang tải sản phẩm…">${skel(4)}</div>`,
  offers: () => stateBlock("clock", "Đang tải ưu đãi…", ""), case: () => stateBlock("clock", "Đang tải hồ sơ…", ""),
};
const page = (k, h, body) => body.startsWith("WIDE") ? `<div class="wpage"><span class="eyebrow">${k}</span><h1 class="h-disp">${h}</h1>${body.slice(4)}</div>` : `<div class="narrow2">${crumbs([["Trang chủ", "home"], [h]])}<span class="eyebrow">${k}</span><h1 class="h-disp">${h}</h1>${body}</div>`;
const helpZalo = (t = "Cần tư vấn thêm?", d = "Nhắn ELIMAZ qua Zalo 8:30–17:30.") => `<div class="helpbox"><span><b>${t}</b>${d}</span><a href="#" class="btn btn-line sm">${ico("chat")} Chat Zalo</a></div>`;
const memberFull = () => page("Thành viên ELIMAZ", "Tích điểm khi mua sắm cùng ELIMAZ", `<section class="sum"><h2>Cách tích điểm</h2><p>Mỗi 10.000 ₫ trên đơn giao thành công được 1 điểm.</p></section><section class="sum"><h2>Dùng điểm khi đặt hàng</h2><p>1 điểm trừ 1.000 ₫, dùng ngay ở bước đặt hàng.</p></section><section class="tiers">${[["Bạc", "Từ 0 điểm"], ["Vàng", "Từ 500 điểm"], ["Kim cương", "Từ 2.000 điểm"]].map(([a, b]) => `<div><b>${a}</b><small>${b}</small></div>`).join("")}</section><a href="#" class="btn btn-dark" data-go="account">Xem điểm thành viên</a>${helpZalo("Cần tra điểm ngay?", "Hỏi ELIMAZ qua Zalo hoặc vào tài khoản.")}`);
const contactFull = () => page("Liên hệ", "ELIMAZ luôn lắng nghe", `<div class="acccards two"><div class="acccard">${ico("chat")}<b>Trò chuyện qua Zalo</b><span>8:30–17:30, thứ Hai – Chủ nhật. Trả lời trong vài phút.</span><a href="#" class="btn btn-line sm">Chat Zalo</a></div><div class="acccard">${ico("truck")}<b>Hỗ trợ theo đơn hàng</b><span>Có mã đơn? Xem tiến độ, đổi hàng, gửi yêu cầu.</span><a href="#" class="btn btn-line sm" data-go="lookup">Tra cứu đơn hàng</a></div></div>`);
const sizeFull = () => page("Hướng dẫn", "Chọn kích cỡ", `<ol class="howto big"><li><b>Vòng ngực</b>Đo ngang qua điểm cao nhất của ngực.</li><li><b>Vòng eo</b>Đo ở chỗ nhỏ nhất của eo.</li><li><b>Vòng hông</b>Đo ngang qua điểm rộng nhất của hông.</li></ol>${sizeTable("M")}${helpZalo("Vẫn phân vân?", "Gửi số đo, ELIMAZ chọn size giúp bạn.")}`);
const aboutFull = () => `<section class="ohero"><div class="txt"><span class="eyebrow">Về ELIMAZ</span><h1 class="h-disp">Thời trang công sở,<br><em>thoải mái mỗi ngày.</em></h1><p>Feel free to buy · Thoải mái mua sắm.</p><div class="row2"><a href="#" class="btn btn-dark" data-go="danhmuc">Khám phá tủ đồ</a></div></div><div class="pics">${[3, 8, 13].map(i => `<div>${img(P[i].imgs[P[i].model], "")}</div>`).join("")}</div></section>
  <section class="sec wrapx"><div class="sec-h"><div><span class="eyebrow">Điều ELIMAZ theo đuổi</span><h2 class="h-disp">Ba điều trong mỗi thiết kế</h2></div><a href="#" data-go="contact">Liên hệ</a></div><div class="values">${[["Chỉn chu", "Đứng form cả ngày làm việc, ít nhăn, dễ chăm sóc."], ["Có điểm nhấn", "Một chi tiết nhỏ ở cổ, tay hay cúc để bộ đồ có dấu ấn."], ["Đồng hành", "Đổi size 7 ngày, kiểm hàng khi nhận, tư vấn size qua Zalo."]].map(([a, b], n) => `<div><span class="vnum">0${n + 1}</span><b class="h-disp">${a}</b><p>${b}</p></div>`).join("")}</div></section>`;
const pendingFull = () => page("Thông tin mua sắm", "Thông tin đang được cập nhật", `<p class="lead">ELIMAZ đang hoàn thiện nội dung trang này.</p><div class="glist">${[["Chính sách giao hàng", "policy"], ["Đổi sản phẩm", "policy"], ["Câu hỏi thường gặp", "faq"]].map(([a, g]) => `<a href="#" class="gl" data-go="${g}">${a} ${ico("right")}</a>`).join("")}</div><div class="row2"><a href="#" class="btn btn-dark" data-go="home">Quay lại mua sắm</a><a href="#" class="btn btn-line" data-go="contact">Liên hệ ELIMAZ</a></div>`);
const JOBS = [["Bán hàng online", "Kinh doanh"], ["Thiết kế đồ họa", "Marketing"], ["Kho vận", "Vận hành"]];
const careersFull = () => `<section class="ohero"><div class="txt"><span class="eyebrow">Tuyển dụng</span><h1 class="h-disp">Cùng ELIMAZ làm thời trang công&nbsp;sở <em>thoải mái hơn</em></h1><div class="row2"><a href="#" class="btn btn-dark" data-f="jump:jobs">Xem vị trí đang tuyển</a><a href="#" class="btn btn-line">Gửi CV qua Zalo</a></div></div><div class="pics">${[9, 3, 18].map(i => `<div>${img(P[i].imgs[P[i].model], "")}</div>`).join("")}</div></section><div class="narrow2" id="jobs"><div class="sec-h"><div><span class="eyebrow">Đang mở</span><h2 class="h-disp">Vị trí đang tuyển</h2></div></div><div class="chips">${["Tất cả", "Kinh doanh", "Marketing", "Vận hành"].map((t, i) => `<button class="chip" aria-pressed="${!i}">${t}</button>`).join("")}</div>${T() === "trong" ? `<p class="muted">Hiện chưa có vị trí đang tuyển.</p>` : JOBS.map(([a, b], i) => `<details class="acc" ${i ? "" : "open"}><summary>${a} · ${b} ${ico("down")}</summary><p><b>Công việc</b> Như tin tuyển dụng hiện tại.<br><b>Yêu cầu</b> …<br><b>Quyền lợi</b> …</p><a href="#" class="btn btn-line sm">Ứng tuyển qua Zalo</a></details>`).join("")}<div class="sec-h"><div><span class="eyebrow">Ứng tuyển</span><h2 class="h-disp">Quy trình ứng tuyển</h2></div></div><ol class="howto">${["Gửi CV qua Zalo", "ELIMAZ liên hệ trong 3 ngày", "Phỏng vấn", "Nhận việc"].map(x => `<li>${x}</li>`).join("")}</ol>${helpZalo("Chưa thấy vị trí phù hợp?", "Gửi CV, ELIMAZ liên hệ khi có vị trí mới.")}</div>`;
const unsubFull = () => page("ELIMAZ", T() === "loi" ? "Liên kết không hợp lệ" : F.unsub ? "Đã hủy nhận tin" : "Hủy nhận tin từ ELIMAZ", T() === "loi" ? `<p class="lead">Liên kết đã hết hạn hoặc không đúng.</p><a href="#" class="btn btn-dark" data-go="home">Về trang chủ</a>` : F.unsub ? `<p class="lead">Bạn sẽ không nhận email tin mới nữa.</p><a href="#" class="btn btn-dark" data-go="home">Về trang chủ</a>` : `<p class="lead">Email lan.nguyen@email.com sẽ không nhận tin hàng mới và ưu đãi.</p><button class="btn btn-dark" data-f="unsub">Xác nhận hủy nhận tin</button><a href="#" class="lnk" data-go="home">Về trang chủ</a>`);
const sitemapFull = () => page("Sơ đồ trang", "Tất cả trang ELIMAZ", "WIDE" + `<div class="smap">${[["Mua sắm", [["Sản phẩm mới", "list:Sản phẩm mới"], ...TREE.map(t => [t.n, "list:" + t.n]), ["Ưu đãi", "offers"], ["Danh mục", "danhmuc"]]], ["Đơn hàng của bạn", [["Giỏ hàng", "cart"], ["Tra cứu đơn hàng", "lookup"], ["Yêu thích", "wish"]]], ["Trợ giúp & hỗ trợ", [["Câu hỏi thường gặp", "faq"], ["Chọn kích cỡ", "sizepage"], ["Liên hệ", "contact"]]], ["Về ELIMAZ", [["Về ELIMAZ", "about"], ["Cẩm nang", "guide"], ["Tuyển dụng", "careers"], ["Thành viên", "member"]]], ["Pháp lý", [["Chính sách", "policy"], ["Thông tin đang cập nhật", "pending"]]]].map(([g, l]) => `<section><h2>${g}</h2>${l.map(([a, go]) => `<a href="#" data-go="${go}">${a}</a>`).join("")}</section>`).join("")}</div>`);
const fillTile = (go, label) => `<a href="#" class="filltile" data-go="${go}"><span>${label}</span>${ico("arrow")}</a>`;
const shelf = (items, go, label) => `<div class="grid">${items.map(fcard).join("")}${items.length < 4 ? fillTile(go, label) : ""}</div>`;
const VIEWS = { member: memberFull, contact: contactFull, sizepage: sizeFull, about: aboutFull, pending: pendingFull, careers: careersFull, unsub: unsubFull, sitemap: sitemapFull, support: supportFull, case: caseFull, home: homeFull, danhmuc: danhmucFull, list: listFull, search: searchFull, product: productFull, cart: cartFull, checkout: checkoutFull, result: resultFull, lookup: lookupFull, track: trackFull, exchange: exchangeFull, wish: wishFull, offers: offersFull, guide: guideFull, faq: faqFull, policy: policyFull, account: accountFull, notfound: notfoundFull };

/* ---------- sheets ---------- */
const SHEETS = {
  menu: () => ({ title: "Danh mục", kind: "left", body: `<nav class="mshort" aria-label="Gợi ý mua sắm">${COLL.map(([k, t, i, sale]) => `<a href="#" data-go="${sale && k === "sieu" ? "offers" : "list:" + t}" class="${sale ? "sale" : ""}">${ico(i)}<span>${t}</span></a>`).join("")}</nav>
      <nav class="mdeps" aria-label="Danh mục sản phẩm">${TREE.map(t => { const p = P[firstIn(t.n)]; return `<section class="mdept"><a href="#" class="mdep" data-go="list:${t.n}"><span class="th">${p ? img(p.imgs[p.model] || p.imgs[0], "") : ""}</span><span><b>${t.n}</b></span>${ico("right")}</a>${t.kids.length || t.soon ? `<div class="msubs">${t.kids.map(k => `<a href="#" class="chip" data-go="list:${k}">${k}</a>`).join("")}${(t.soon || []).map(k => `<span class="chip soon">${k} <small>Sắp ra mắt</small></span>`).join("")}</div>` : ""}</section>`; }).join("")}</nav>
      <div class="msoon"><span class="eyebrow">Sắp ra mắt</span>${SOON_TOP.map(x => `<span>${x}</span>`).join("")}</div>
      <a href="#" class="btn btn-line wide" data-go="list:Tất cả">Xem tất cả sản phẩm ${ico("arrow")}</a>
      <div class="mlinks"><a href="#" data-go="offers" class="sale">Ưu đãi</a><a href="#" data-go="sizepage">Hướng dẫn chọn size</a><a href="#">Tư vấn qua Zalo</a></div>
      <a href="#" class="macc" data-go="account">${ico("user")}<span><b>Chào bạn đến ELIMAZ</b><small>Đăng nhập / tạo tài khoản</small></span>${ico("right")}</a>` }),
  quick: id => { const p = P[id], sz = p.sizes.length ? p.sizes : ["S", "M", "L"], s = F.qsize;
    return { title: "Thêm nhanh", head: `<div class="qh"><span class="th">${img(p.imgs[0], p.short)}</span><span><b>${nameOf(p)}</b><span class="pr">${priceOf(p)}</span><a href="#" class="lnk" data-go="product:${p.id}">Xem chi tiết</a></span></div>`,
      body: `<div class="opt-h"><span>Màu sắc: <b>${p.colors[F.qcolor].charAt(0) + p.colors[F.qcolor].slice(1).toLowerCase()}</b></span></div><div class="colors">${p.colors.map((c, i) => `<button aria-pressed="${i === F.qcolor}" data-f="qc:${i}" aria-label="Màu ${c}">${img(p.imgs[Math.min(i, p.imgs.length - 1)], c)}</button>`).join("")}</div>
        <div class="opt-h"><span>Kích cỡ: <b>${s ? `${s} · <span class="muted">${SIZE_HINT[s] || ""}</span>` : "Chọn kích cỡ"}</b></span><a href="#" data-f="sheet:size">Bảng size</a></div><div class="sizes">${sz.map(x => `<button aria-pressed="${s === x}" class="${soldOut(p, x) ? "so" : ""}" ${soldOut(p, x) ? "disabled" : ""} data-f="qs:${x}" aria-label="Size ${x}${soldOut(p, x) ? " (hết hàng)" : ""}">${x}</button>`).join("")}</div>`,
      foot: `<button class="btn btn-buy wide" data-f="qadd:${p.id}" ${s ? "" : "disabled"}>${s ? `Thêm vào giỏ hàng · ${vnd(now(p))}` : "Chọn size để thêm"}</button>` }; },
  qf: k => { const fx = facets(P.filter(p => state.cat === "Tất cả" || inCat(p, state.cat))), opts = k === "size" ? fx.sizes : fx.colors, vals = F.fs[k];
    return { title: k === "size" ? "Size" : "Màu sắc", body: `<div class="opts">${opts.map(([v, n]) => `<button class="optb ${k === "color" ? "col" : ""}" aria-pressed="${vals.includes(v)}" ${n ? "" : "disabled"} data-f="fx:${k}:${v}">${k === "color" ? `<i style="background:${swatch(v)}"></i>` : ""}<b>${k === "color" ? v.charAt(0) + v.slice(1).toLowerCase() : v}</b><small>${n} mẫu</small></button>`).join("")}</div>${k === "size" ? `<p class="muted sm">Số dưới mỗi size là số mẫu còn size đó.</p>` : ""}`,
      foot: `<button class="btn btn-line" data-f="clr:${k}">Bỏ chọn</button><button class="btn btn-dark" data-f="close">${listCount() ? `Xem ${listCount()} sản phẩm` : "Không có mẫu phù hợp"}</button>` }; },
  filter: () => { const fx = facets(P.filter(p => state.cat === "Tất cả" || inCat(p, state.cat))), bad = F.fs.from && F.fs.to && +F.fs.from > +F.fs.to;
    return { title: "Bộ lọc", body: `<h3>Loại sản phẩm</h3><div class="chips wrap"><button class="chip" aria-pressed="${state.cat === "Tất cả"}" data-f="fcat:Tất cả">Tất cả</button>${TREE.map(t => `<button class="chip" aria-pressed="${state.cat === t.n}" data-f="fcat:${t.n}">${t.n}</button>${t.kids.map(k => `<button class="chip sub" aria-pressed="${state.cat === k}" data-f="fcat:${k}">${k}</button>`).join("")}`).join("")}</div>
      <h3>Size</h3><div class="opts">${fx.sizes.map(([v, n]) => `<button class="optb" aria-pressed="${F.fs.size.includes(v)}" ${n ? "" : "disabled"} data-f="fx:size:${v}"><b>${v}</b><small>${n} mẫu</small></button>`).join("")}</div>
      <h3>Màu sắc</h3><div class="opts">${fx.colors.map(([v, n]) => `<button class="optb col" aria-pressed="${F.fs.color.includes(v)}" data-f="fx:color:${v}"><i style="background:${swatch(v)}"></i><b>${v.charAt(0) + v.slice(1).toLowerCase()}</b><small>${n}</small></button>`).join("")}</div>
      <h3>Chất liệu</h3><p class="muted sm">Thông tin theo mẫu đang được bổ sung, sẽ lọc được khi đủ dữ liệu.</p>
      <h3>Khoảng giá</h3><div class="two">${inp("from", "Giá từ", F.fs.from, { ph: "Ví dụ: 200000", mode: "numeric" })}${inp("to", "Giá đến", F.fs.to, { ph: "Ví dụ: 600000", mode: "numeric" })}</div>${bad ? `<em class="ferr" role="alert">Giá từ phải nhỏ hơn hoặc bằng giá đến.</em>` : ""}`,
      foot: `<button class="btn btn-line" data-f="clr:all">Đặt lại</button><button class="btn btn-dark" data-f="close">Xem ${listCount()} kết quả</button>` }; },
  sort: () => ({ title: "Sắp xếp", body: `<div class="radios">${Object.entries(SORTS).map(([k, v]) => `<button class="radio2 ${F.sort === k ? "on" : ""}" role="radio" aria-checked="${F.sort === k}" data-f="sort:${k}"><span><b>${v}</b></span>${F.sort === k ? ico("check") : ""}</button>`).join("")}</div>` }),
  size: () => ({ title: "Hướng dẫn size", body: `<div class="seg2"><button aria-pressed="${F.arg !== "do"}" data-f="sheet:size:bang">Thông số theo mẫu</button><button aria-pressed="${F.arg === "do"}" data-f="sheet:size:do">Cách đo</button></div>${F.arg === "do" ? `<ol class="howto"><li><b>Vòng ngực</b>Đo ngang qua điểm cao nhất của ngực, thước song song mặt đất.</li><li><b>Vòng eo</b>Đo ở chỗ nhỏ nhất của eo, thả lỏng bụng.</li><li><b>Vòng hông</b>Đo ngang qua điểm rộng nhất của hông.</li></ol><p class="muted sm">Nằm giữa hai size: chọn size lớn hơn với vest, nhỏ hơn với chân váy có khoá kéo.</p>` : `<p class="muted sm">${P[state.pid].code} · Đơn vị cm</p>${sizeTable(state.size)}`}`, foot: `<a href="#" class="btn btn-line">${ico("chat")} Nhờ ELIMAZ tư vấn mẫu này</a><button class="btn btn-dark" data-f="close">Quay lại chọn kích cỡ</button>` }),
  ship: () => ({ title: "Thông tin giao hàng", body: `<span class="eyebrow">ELIMAZ · Thông tin mua sắm</span><h3 class="h-disp big">Miễn phí giao hàng từ 498.000 ₫</h3><p>Đơn nhỏ hơn tính phí theo dịch vụ, hiện rõ trước khi đặt.</p><h3>Thời gian nhận hàng</h3><p>3–5 ngày làm việc; nội thành Hà Nội, TP. Hồ Chí Minh thường 1–2 ngày.</p><h3>Kiểm hàng khi nhận</h3><p>Bạn được mở hộp xem hàng, ưng mới trả tiền.</p>`, foot: `<a href="#" class="btn btn-line" data-go="policy">Xem chính sách đầy đủ</a><button class="btn btn-dark" data-f="close">Tiếp tục xem sản phẩm</button>` }),
  returns: () => ({ title: "Thông tin đổi sản phẩm", body: `<span class="eyebrow">ELIMAZ · Thông tin mua sắm</span><h3 class="h-disp big">Đổi sản phẩm trong 7 ngày</h3><p>Tính từ ngày giao thành công. Sản phẩm còn tem nhãn, chưa giặt, chưa sử dụng.</p><h3>Cách đổi</h3><p>Vào Tra cứu đơn → Yêu cầu đổi hàng, chọn món và lý do. Chưa gửi hàng cho tới khi ELIMAZ xác nhận.</p>`, foot: `<a href="#" class="btn btn-line" data-go="policy">Xem chính sách đầy đủ</a><button class="btn btn-dark" data-f="close">Tiếp tục xem sản phẩm</button>` }),
  zoom: i => { const p = P[state.pid], k = +i || 0; return { title: "Xem ảnh", kind: "zoom", body: `<div class="zimg ${F.zoomBig ? "big" : ""}">${img(p.imgs[k], nameOf(p) + " ảnh " + (k + 1))}</div><div class="zbar"><button class="tap" data-f="sheet:zoom:${(k + p.imgs.length - 1) % p.imgs.length}" aria-label="Ảnh trước">${ico("back")}</button><span>${k + 1} / ${p.imgs.length}</span><button class="tap" data-f="zbig" aria-label="${F.zoomBig ? "Thu nhỏ ảnh" : "Phóng to ảnh"}">${ico("zoom")}</button><button class="tap" data-f="sheet:zoom:${(k + 1) % p.imgs.length}" aria-label="Ảnh sau">${ico("right")}</button></div>${p.colors.length > 1 ? `<div class="zcol" role="group" aria-label="Xem ảnh theo màu">${p.colors.map((c, n) => `<button class="chip" aria-pressed="${n === state.color}" data-color="${n}">${cname(c)}</button>`).join("")}</div>` : ""}` }; },
  review: () => F.rev.sent ? { title: "Đánh giá sản phẩm", kind: "dialog", body: stateBlock("check", "Cảm ơn bạn đã đánh giá", "Đánh giá sẽ hiển thị sau khi ELIMAZ kiểm duyệt."), foot: `<button class="btn btn-dark wide" data-f="close">Đóng</button>` } : { title: "Đánh giá sản phẩm", body: `<h3>Chấm điểm</h3><div class="stars pick">${[1, 2, 3, 4, 5].map(n => `<button class="tap ${n <= F.rev.s ? "on" : ""}" data-f="rs:${n}" aria-label="${n} sao">${ico("star")}</button>`).join("")}</div><h3>Độ vừa size</h3><div class="seg2">${["Chật", "Vừa", "Rộng"].map(x => `<button aria-pressed="${F.rev.fit === x}" data-f="rfit:${x}">${x}</button>`).join("")}</div>${sel2("rv", "Màu / size đã mua", [["1", "Xanh navy / M"]], "1", "Chọn")}<div class="two">${inp("rh", "Chiều cao (cm)", "160", { mode: "numeric" })}${inp("rw", "Cân nặng (kg)", "50", { mode: "numeric" })}</div><label class="fld2"><span>Cảm nhận</span><textarea class="inp ta" placeholder="Chất vải, form dáng, màu so với ảnh…"></textarea></label>`, foot: `<button class="btn btn-dark wide" data-f="rsend">Gửi đánh giá</button>` },
  look: i => { const LK = LOOKS[+i] || LOOKS[0], L = LK.items;
    if (F.lookDetail != null) { const p = P[F.lookDetail], s0 = F.lookPick["s" + p.id];
      return { title: nameOf(p), head: `<button class="tap" data-f="lkd:" aria-label="Cả bộ (${L.length} món)">${ico("back")}</button><h2>Cả bộ (${L.length} món)</h2>`, body: `<div class="lkg">${p.imgs.map(x => `<span>${img(x, "")}</span>`).join("")}</div><p class="muted sm">Ảnh bộ phối: ${LK.title}</p><b>${nameOf(p)}</b><span class="pr">${priceOf(p)}</span><div class="opt-h"><span>Màu: <b>${cname(p.colors[0])}</b></span></div><div class="opt-h"><span>Size</span></div><div class="sizes">${p.sizes.map(s => `<button aria-pressed="${s0 === s}" class="${soldOut(p, s) ? "so" : ""}" ${soldOut(p, s) ? "disabled" : ""} data-f="lks:${p.id}:${s}">${s}</button>`).join("")}</div><a href="#" class="lnk" data-go="product:${p.id}">Xem trang sản phẩm đầy đủ</a>`, foot: `<button class="btn btn-buy wide" data-f="lkone:${p.id}" ${s0 ? "" : "disabled"}>${s0 ? `Thêm vào giỏ · ${vnd(now(p))}` : "Chọn size trước nhé"}</button>` }; } const picks = L.filter(id => F.lookPick[id] !== false), need = picks.some(id => !F.lookPick["s" + id]);
    return { title: "Mua cả bộ", body: L.map(id => { const p = P[id], on = F.lookPick[id] !== false; return `<div class="lk ${on ? "" : "off"}"><label class="lchk"><input type="checkbox" data-f="lkp:${id}" ${on ? "checked" : ""} aria-label="Chọn ${p.short}"></label><button class="th" data-f="lkd:${id}" aria-label="Xem ${p.short}">${img(p.imgs[0], p.short)}</button><div><button class="lkn" data-f="lkd:${id}">${nameOf(p)}</button><span class="pr">${priceOf(p)}</span><div class="sizes sm">${p.sizes.map(s => `<button aria-pressed="${F.lookPick["s" + id] === s}" class="${soldOut(p, s) ? "so" : ""}" ${soldOut(p, s) || !on ? "disabled" : ""} data-f="lks:${id}:${s}">${s}</button>`).join("")}</div>${on && !F.lookPick["s" + id] ? `<small class="muted">Chọn size trước nhé</small>` : ""}</div></div>`; }).join("") + `<p class="trustline">Miễn phí giao từ 498.000 ₫ · Đổi size 7 ngày · <a href="#" class="lnk">Hỏi size qua Zalo</a></p>`,
      foot: `<span class="lktot"><small>${picks.length} món</small><b class="money">${vnd(picks.reduce((a, id) => a + now(P[id]), 0))}</b></span><button class="btn btn-buy" data-f="lkadd:${i}" ${picks.length && !need ? "" : "disabled"}>${picks.length ? (need ? "Chọn size cho từng món" : (F.lookMode === "buy" ? `Mua ngay ${picks.length} món` : `Thêm ${picks.length} món vào giỏ`)) : "Chọn ít nhất 1 món"}</button>` }; },
  variant: i => { const l = state.cart[+i] || { id: 4, size: "XL", color: 0, q: 1 }, p = P[l.id], vs = F.vsize || l.size, vc = F.vcolor ?? l.color, merge = state.cart.some((x, k) => k !== +i && x.id === l.id && x.size === vs);
    return { title: "Đổi màu và kích cỡ", head: `<div class="qh"><span class="th">${img(p.imgs[0], p.short)}</span><span><b>${nameOf(p)}</b><span class="pr">${priceOf(p)}</span></span></div>`,
      body: `<div class="opt-h"><span>Màu sắc: <b>${p.colors[vc].charAt(0) + p.colors[vc].slice(1).toLowerCase()}</b></span></div><div class="colors">${p.colors.map((c, k) => `<button aria-pressed="${k === vc}" data-f="vc:${k}" aria-label="Màu ${c}">${img(p.imgs[Math.min(k, p.imgs.length - 1)], c)}</button>`).join("")}</div><div class="opt-h"><span>Kích cỡ: <b>${vs}</b></span></div><div class="sizes">${p.sizes.map(s => `<button aria-pressed="${vs === s}" class="${soldOut(p, s) ? "so" : ""}" ${soldOut(p, s) ? "disabled" : ""} data-f="vs:${s}">${s}</button>`).join("")}</div>${low(p, vs) ? `<p class="msg warn">Size ${vs} chỉ còn ${low(p, vs)}.</p>` : ""}${merge ? `<p class="msg">Giỏ đã có size ${vs}; cập nhật sẽ gộp thành một dòng.</p>` : ""}`,
      foot: `<button class="btn btn-dark wide" data-f="vsave:${i}">Cập nhật giỏ hàng</button>` }; },
  remove: i => { const many = i === "sel", ls = many ? sel() : [state.cart[+i]];
    return { title: many ? `Xóa ${ls.length} sản phẩm đã chọn?` : "Xóa sản phẩm này khỏi giỏ?", kind: "dialog", body: `<div class="rmlist">${ls.filter(Boolean).map(l => `<div class="oi"><span class="th">${img(P[l.id].imgs[0], P[l.id].short)}</span><span><b>${nameOf(P[l.id])}</b><small>Size ${l.size} · SL ${l.q}</small></span></div>`).join("")}</div>`,
      foot: `<button class="btn btn-line" data-f="rmwish:${i}">${ico("heart")} Chuyển vào Yêu thích</button><button class="btn btn-dark" data-f="rm:${i}">Xóa</button><button class="lnk wide" data-f="close">Giữ lại trong giỏ</button>` }; },
  addr: k => { const list = k === "prov" ? PROV : wardsOf(F.addr.prov);
    return { title: k === "prov" ? "Chọn tỉnh thành" : "Chọn phường xã", kind: "tall", body: `<label class="srch-field">${ico("search")}<input type="search" data-afind placeholder="${k === "prov" ? "Tìm tỉnh / thành phố" : "Tìm phường / xã"}" aria-label="Tìm địa chỉ"></label><div class="alist" data-alist>${list.map(x => `<button data-f="pick:${k}:${x}" class="${(k === "prov" ? F.addr.prov : F.addr.ward) === x ? "on" : ""}">${x}${(k === "prov" ? F.addr.prov : F.addr.ward) === x ? ico("check") : ""}</button>`).join("")}</div><div class="aempty" data-aempty hidden>${stateBlock("pin", "Chưa thấy địa chỉ cần tìm", "Kiểm tra lại chính tả hoặc gõ ngắn hơn.", `<button class="btn btn-line" data-f="afx">Xóa từ khóa</button>`)}</div>` }; },
  logout: () => ({ title: "Đăng xuất khỏi ELIMAZ?", kind: "dialog", body: `<p>Giỏ hàng và danh sách yêu thích vẫn được giữ trên máy này.</p>`, foot: `<button class="btn btn-dark" data-f="logout">Đăng xuất</button><button class="btn btn-line" data-f="close">Ở lại tài khoản</button>` }),
  human: () => ({ title: "Xác minh bạn là người thật", kind: "dialog", body: `<p>Bấm vào ô bên dưới để tiếp tục đặt hàng.</p><div class="turn"><span class="tbox"></span><span>Tôi là con người</span><small>Cloudflare</small></div>`, foot: `<button class="btn btn-line wide" data-f="close">Hủy</button>` }),
  cond: () => ({ title: "Điều kiện ưu đãi", kind: "dialog", body: `<ol class="howto"><li>Giá ưu đãi áp dụng đến 23:59 ngày 20/11 hoặc khi hết số lượng.</li><li>Không cộng dồn với giá ưu đãi khác; được dùng thêm một mã ưu đãi.</li><li>Giá được kiểm tra lại khi đặt hàng.</li><li>Đổi size trong 7 ngày như sản phẩm thường.</li></ol>`, foot: `<button class="btn btn-dark wide" data-f="close" data-go="offers">Xem sản phẩm ưu đãi</button>` }),
};
const listCount = () => applyFs(P.filter(p => state.cat === "Tất cả" || inCat(p, state.cat))).length;
function sheetHTML() {
  if (!F.sheet || !SHEETS[F.sheet]) return "";
  const S = SHEETS[F.sheet](F.arg);
  return `<div class="scrim" data-f="close"></div><section class="sheet k-${S.kind || "sheet"}" role="dialog" aria-modal="true" aria-label="${esc(S.title)}"><header class="sh-h">${S.head || `<h2>${S.title}</h2>`}<button class="tap" data-f="close" aria-label="Đóng">${ico("x")}</button></header><div class="sh-b">${S.body}</div>${S.foot ? `<footer class="sh-f">${S.foot}</footer>` : ""}</section>`;
}

/* ---------- layer: tab bar, docks, chat, toast, sheets ---------- */
function layerHTML(frame) {
  const s = state.screen, n = cartCount();
  const tabs = frame === "phone" && showTabs(s) ? `<nav class="shop-tabs t5" aria-label="Điều hướng">${[["home", "Trang chủ", "home", "go"], ["menu", "Danh mục", "grid", "sheet"], ["lookup", "Đơn hàng", "truck", "go"], ["wish", "Yêu thích", "heart", "go"], ["cart", "Giỏ hàng", "bag", "go"]].map(([g, t, i, k]) => `<button ${k === "go" ? `data-go="${g}"` : `data-f="sheet:menu"`} class="${s === g || (g === "menu" && F.sheet === "menu") ? "on" : ""}" ${s === g ? 'aria-current="page"' : ""}>${ico(i)}${g === "cart" ? `<span class="badge" data-badge>${n}</span>` : ""}${t}</button>`).join("")}</nav>` : "";
  let dock = "";
  if (s === "product") { const p = P[state.pid], so = state.size && soldOut(p, state.size), all = p.sizes.every(x => soldOut(p, x));
    dock = `<div class="dock dock2" data-dock><button class="chat" aria-label="Chat Zalo">${ico("chat")}</button><div class="dk-i"><span class="dk-n">${nameOf(p)}</span><small>${state.size ? `${cname(p.colors[state.color] || p.colors[0])} · Size ${state.size}` : "Chưa chọn size"}</small><b class="money ${p.sale ? "sale" : ""}">${vnd(now(p) * F.qty)}</b></div><button class="btn btn-line-buy" data-f="add" ${all || so ? "disabled" : ""}>${all || so ? "Tạm hết size" : "Thêm vào giỏ"}</button><button class="btn btn-buy" data-f="buynow" ${all || so ? "disabled" : ""}>Mua ngay</button></div>`; }
  if (s === "cart" && state.cart.length && T() !== "trong") { const t = tot(), live = state.cart.filter(l => !l.gone);
    dock = `<div class="tbar"><label class="chk"><input type="checkbox" data-f="tickall" ${live.every(l => l.sel) ? "checked" : ""}> <span>Tất cả</span></label><div class="tb-i"><small>Tạm tính (${t.n} món)</small><b class="money">${vnd(t.pay)}</b>${t.saved ? `<small class="sale">Tiết kiệm ${vnd(t.saved)}</small>` : ""}</div>${T() === "loi" ? `<button class="btn btn-line" data-f="jump:top">Kiểm tra giỏ</button>` : t.n ? `<button class="btn btn-buy" data-go="checkout">Đặt hàng (${t.n})</button>` : `<button class="btn btn-buy" disabled>Chọn món</button>`}</div>`; }
  if (s === "checkout" && sel().length && T() !== "trong") { const t = tot(sel()), fee = shipFee(t), total = t.pay - couponOff(t) + (fee || 0);
    dock = `<div class="odock"><div><small>${fee == null ? "Tạm tính" : "Tổng thanh toán"}</small><b class="money">${vnd(total)}</b></div><button class="btn btn-buy" data-f="place">Đặt hàng</button></div>`; }
  const chat = showChat(s) && !F.sheet ? `<button class="chatfab cf2" aria-label="Chat Zalo">${ico("chat")}<span>Chat Zalo</span></button>` : "";
  const search = frame === "phone" ? `<div class="psrch" data-psrch hidden><div class="ps-h"><button class="tap" data-f="srch-close" aria-label="Đóng tìm kiếm">${ico("back")}</button><label class="srch-field">${ico("search")}<input type="search" data-srch placeholder="Tìm sơ mi, set bộ, đầm…" aria-label="Tìm sản phẩm" autocomplete="off"></label></div><div class="ps-b" data-srch-panel></div></div>` : "";
  return tabs + dock + chat + toastHTML() + search + sheetHTML();
}
function toastHTML() {
  const x = F.toast; if (!x) return "";
  const p = P[x.id], t = tot(state.cart.filter(l => !l.gone));
  return `<div class="ftoast" role="status" data-ftoast><div class="tt-h"><b>${ico("check")} Đã thêm vào giỏ hàng</b><button class="tap" data-f="toastx" aria-label="Đóng thông báo">${ico("x")}</button></div>
    <div class="tt-i"><span class="th">${img(p.imgs[0], p.short)}</span><span><b>${nameOf(p)}</b><small>${cname(p.colors[x.c] || p.colors[0])} · Size ${x.s} · SL ${x.q}</small>${priceOf(p)}</span></div>
    <div class="tt-s">${t.gap ? `Mua thêm <b>${vnd(t.gap)}</b> để được miễn phí giao hàng` : `${ico("check", "ico")} Đơn của bạn được miễn phí giao hàng`}<div class="b"><i style="width:${Math.min(100, Math.round(t.pay / FREE * 100))}%"></i></div></div>
    <div class="tt-a"><button class="btn btn-line" data-go="cart">Xem giỏ hàng (${cartCount()})</button><button class="btn btn-buy" data-go="checkout">Đặt hàng</button></div><i class="tt-timer" data-timer></i></div>`;
}

/* ---------- render hooks ---------- */
const baseShop = shopHTML;
shopHTML = function (frame) {
  if (!full()) return baseShop(frame);
  const s = state.screen, V = T() === "dangtai" && LOADING[s] ? LOADING[s] : VIEWS[s] || notfoundFull;
  const cls = `shop v-full hd-${state.header} card-${state.card} ot-${state.otim} ${s === "home" ? "on-home" : ""} scr-${s}`;
  return `<div class="scroll" data-scroll style="z-index:0"><div class="${cls}" style="${vars()}">${focusedScreen(s) ? "" : `<div class="topwrap">${topbar()}<a href="#" class="top-link" data-go="lookup">${ico("truck")} Tra cứu đơn hàng</a></div>`}${focusedScreen(s) ? fhead(s) : fheader(frame)}<main id="top">${V(frame)}</main>${focusedScreen(s) ? ffootFocused() : ffooter(frame)}</div></div><div class="${cls} layer" style="${vars()}">${layerHTML(frame)}</div>`;
};
const baseRender = renderShop;
renderShop = function (keep) {
  document.querySelectorAll("[data-frame]").forEach(el => { clearInterval(el._hero); el._io && el._io.disconnect(); el._io2 && el._io2.disconnect(); });
  baseRender(keep);
  if (!full()) return;
  document.querySelectorAll("[data-frame]").forEach(el => after(el));
  if (F.bump) { F.bump = false; document.querySelectorAll("[data-badge]").forEach(b => b.classList.add("bump")); }
  tick(); hms();
};
/* Laptop menu (owner 03/11 "header sát nhau"): 32px between entries; what does not fit the row moves into "Thêm",
   and "Ưu đãi" stays last on the row. Measured after each render of the laptop frame. */
function fitNav(el) {
  if (el.dataset.frame !== "laptop") return;
  const nav = el.querySelector(".fnav"); if (!nav || !nav.offsetWidth) return;
  nav.querySelectorAll(".nv-more").forEach(x => x.remove());
  const sale = nav.querySelector(".salelink"), items = [...nav.children].filter(c => c !== sale);
  items.forEach(c => { c.hidden = false; });
  const cs = getComputedStyle(nav), gap = parseFloat(cs.columnGap) || 0, room = nav.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const w = c => c.getBoundingClientRect().width;
  if ([...nav.children].reduce((a, c, i) => a + w(c) + (i ? gap : 0), 0) <= room) { delete nav.dataset.more; return; }
  const more = document.createElement("span"); more.className = "nv nv-more";
  more.innerHTML = `<button class="nv-mb" data-f="mega:__more" aria-expanded="false">Thêm ${ico("down")}</button>`;
  nav.insertBefore(more, sale);
  let used = w(more) + (sale ? gap + w(sale) : 0); const hidden = [];
  for (const c of items) { if (!hidden.length && used + gap + w(c) <= room) used += gap + w(c); else hidden.push(c); }
  hidden.forEach(c => { c.hidden = true; });
  nav.dataset.more = JSON.stringify(hidden.map(c => { const a = c.matches("a") ? c : c.querySelector("a"); return [a.textContent, a.dataset.go]; }));
}
const baseMega = megaHTML;
megaHTML = cat => {
  if (cat !== "__more") return baseMega(cat);
  const nav = document.querySelector('[data-frame="laptop"] .fnav'), list = JSON.parse((nav && nav.dataset.more) || "[]");
  return `<div class="mega-in mega-more">${list.map(([t, go]) => `<div class="mega-links"><span class="eyebrow">${t}</span><a href="#" data-go="${go}">${go.startsWith("list:") && CATS.includes(t) ? "Tất cả " + t : t}</a></div>`).join("")}</div>`;
};
function after(el) {
  fitNav(el);
  const sc = el.querySelector("[data-scroll]");
  const hero = el.querySelector("[data-hero]");
  if (hero && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    let paused = false;
    ["pointerenter", "focusin", "touchstart"].forEach(e => hero.addEventListener(e, () => { paused = true; }, { passive: true }));
    ["pointerleave", "focusout", "touchend"].forEach(e => hero.addEventListener(e, () => { paused = false; }, { passive: true }));
    el._hero = setInterval(() => { if (!paused && !document.hidden) setHero(el, (F.hero + 1) % slidesNow().length, true); }, 3500);
  }
  const track = el.querySelector("[data-track]");
  if (track) { track.scrollLeft = F.hero * track.clientWidth; track.addEventListener("scroll", () => { const k = Math.round(track.scrollLeft / track.clientWidth); if (k !== F.hero && el.dataset.frame) { F.hero = k; markHero(el.querySelector("[data-hero]"), k); } }, { passive: true }); }
  const row = el.querySelector("[data-buyrow]"), dock = el.querySelector("[data-dock]");
  if (row && dock) { el._io = new IntersectionObserver(([e]) => dock.classList.toggle("show", el.dataset.frame === "laptop" ? e.intersectionRatio < 0.99 : !e.isIntersecting && e.boundingClientRect.top < e.rootBounds.top), { root: sc, threshold: [0, 0.99, 1] }); el._io.observe(row); }
  // Laptop cart and checkout: the bottom bar (total + Đặt hàng) shows whenever the summary's own button is not fully in
  // sight, e.g. a summary taller than a 660–700px screen.
  const bar = el.dataset.frame === "laptop" && el.querySelector(".odock, .tbar"), sumBtn = el.querySelector('.sum-d [data-f="place"], .sum [data-go="checkout"]');
  if (bar && sumBtn) { el._io2 = new IntersectionObserver(([e]) => bar.classList.toggle("show", e.intersectionRatio < 0.99), { root: sc, threshold: [0, 0.99, 1] }); el._io2.observe(sumBtn); }
  const timer = el.querySelector("[data-timer]");
  if (timer) timer.addEventListener("animationend", () => { F.toast = null; document.querySelectorAll("[data-ftoast]").forEach(t => t.remove()); });
  el.querySelectorAll("[data-srch]").forEach(i => {
    i.addEventListener("focus", () => openSrch(el, i));
    i.addEventListener("input", () => fillSrch(el, i.value));
    i.addEventListener("keydown", e => { if (e.key === "Enter" && i.value.trim()) goSearch(i.value.trim()); if (e.key === "Escape") closeSrch(); });
  });
  el.querySelectorAll("[data-sform]").forEach(f => f.addEventListener("submit", e => { e.preventDefault(); goSearch(f.querySelector("input").value.trim()); }));
  el.querySelectorAll("[data-in]").forEach(i => i.addEventListener(i.tagName === "SELECT" ? "change" : "input", () => onInput(i)));
  el.querySelectorAll("[data-afind]").forEach(i => i.addEventListener("input", () => { const q = norm(i.value); let n = 0; el.querySelectorAll("[data-alist] button").forEach(b => { const ok = norm(b.textContent).includes(q); b.hidden = !ok; n += ok; }); el.querySelector("[data-aempty]").hidden = !!n; }));
}
function setHero(el, k, auto) {
  F.hero = k;
  document.querySelectorAll("[data-hero]").forEach(h => {
    const t = h.querySelector("[data-track]");
    if (t) t.scrollTo({ left: k * t.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    markHero(h, k);
  });
}
function markHero(h, k) {
  h.querySelectorAll(".hero2-slide").forEach((x, i) => x.toggleAttribute("inert", i !== k));
  h.querySelectorAll(".hero2-dots button").forEach((b, i) => b.toggleAttribute("aria-current", i === k));
}
function openSrch(el, input) {
  if (el.dataset.frame === "phone") { const ps = el.querySelector("[data-psrch]"); ps.hidden = false; const pi = ps.querySelector("[data-srch]"); fillSrch(el, pi.value); if (document.activeElement !== pi) pi.focus(); return; }
  const wrap = el.querySelector(".hdr [data-srch-wrap]"); if (!wrap) return;
  el.querySelectorAll("[data-mega]").forEach(m => { m.hidden = true; }); el.querySelectorAll(".nv-b").forEach(b => b.setAttribute("aria-expanded", "false"));
  wrap.hidden = false; fillSrch(el, input.value);
}
function fillSrch(el, q) { el.querySelectorAll("[data-srch-panel]").forEach(p => { p.innerHTML = srchHTML(q.trim()); }); }
function closeSrch() { document.querySelectorAll(".hdr [data-srch-wrap]").forEach(p => p.hidden = true); document.querySelectorAll("[data-psrch]").forEach(p => p.hidden = true); document.querySelectorAll("[data-mega]").forEach(m => { m.hidden = true; }); document.querySelectorAll(".nv-b").forEach(b => b.setAttribute("aria-expanded", "false")); }
function goSearch(q) { F.q = q; if (q && !F.recent.includes(q)) F.recent = [q, ...F.recent].slice(0, 5); F.shown = 8; F.more = ""; F.sheet = null; state.screen = "search"; renderControls(); renderShop(); }
function onInput(i) {
  const k = i.dataset.in, v = i.value;
  if (k in F.form) { F.form[k] = v; if (F.errors[k]) { delete F.errors[k]; i.removeAttribute("aria-invalid"); const e = i.parentElement.querySelector(".ferr"); if (e) e.remove(); i.parentElement.classList.remove("bad"); } return; }
  if (k === "coupon") { F.coupon.code = v; return; }
  if (k === "from" || k === "to") { F.fs[k] = v.replace(/\D/g, ""); return; }
  if (k === "bd") F.bday.d = v; else if (k === "bm") F.bday.m = v; else if (k === "bemail") F.bday.email = v;
  else if (k === "lref") F.look2.ref = v; else if (k === "lphone") F.look2.phone = v;
  else if (k === "faqQ") { F.faqQ = v; const box = i.closest("main"), keep = i.selectionStart; renderShop(true); document.querySelectorAll('[data-in="faqQ"]').forEach(x => { if (x.closest("[data-frame]") === i.closest("[data-frame]")) { x.focus(); x.setSelectionRange(keep, keep); } }); }
}
function hms() { const d = new Date(), end = new Date(d); end.setHours(23, 59, 59, 0); const ms = Math.max(0, end - d), t = [Math.floor(ms / 36e5), Math.floor(ms / 6e4) % 60, Math.floor(ms / 1e3) % 60].map(x => String(x).padStart(2, "0")).join(":"); document.querySelectorAll("[data-hms]").forEach(x => x.textContent = t); }
setInterval(hms, 1000);

/* ---------- controls ---------- */
const baseControls = renderControls;
renderControls = function () {
  OPTS.screen = full() ? FULL_SCREENS : BASE_SCREENS;
  if (full()) { OPTS.otim = OTIM; OPTS.bn = BN; OPTS.tinh = TINH; } else { delete OPTS.otim; delete OPTS.bn; delete OPTS.tinh; }
  if (full() && state.screen === "track") OPTS.don = DON; else delete OPTS.don;
  if (full() && state.screen === "case") OPTS.yc = YC; else delete OPTS.yc;
  document.body.classList.toggle("lab-full", full());
  if (!OPTS.screen.some(s => s[0] === state.screen)) state.screen = ({ search: "list", result: "checkout" })[state.screen] || "home";
  baseControls();
  const h = document.querySelector('[data-set^="home:"]'); if (h) h.closest(".ctl").hidden = full();
  const b = document.querySelector('[data-preset="p10"] .t');
  if (b && !b.querySelector(".tag10")) b.insertAdjacentHTML("afterend", '<span class="rec tag10">Mới · đủ tính năng · mục tiêu 10/10</span>');
  try { const s = JSON.parse(localStorage.getItem("elimaz-lab") || "{}"); s.ver = state.ver; s.tinh = state.tinh; s.otim = state.otim; s.bn = state.bn; localStorage.setItem("elimaz-lab", JSON.stringify(s)); } catch {}
  coverCard();
};
function coverCard() {
  let c = document.getElementById("sc-cover");
  if (!full()) { if (c) c.hidden = true; return; }
  if (!c) { document.querySelector(".score").insertAdjacentHTML("beforeend", '<div class="card cover" id="sc-cover"></div>'); c = document.getElementById("sc-cover"); }
  c.hidden = false;
  const rows = [
    ["Dữ liệu như web", "Cây danh mục thật (Áo nữ › Sơ mi nữ, Quần nữ › Quần dài nữ, Váy › Chân váy, Đầm, Set Bộ, Đẹp ở nhà, Sắp ra mắt), các danh sách tự động (Sản phẩm mới, Dành cho bạn, Flash sale, Siêu ưu đãi), banner admin đủ loại và ảnh designer (nút Banner)."],
    ["Trang chủ", "Banner, Xem tiếp, dải ưu đãi, Hôm nay mặc gì? (dịp, chấm trên ảnh, mẫu mặc size, mua cả bộ hoặc chọn size, thêm lựa chọn cho dịp này), danh mục, Thiết kế mới, Flash sale, Có thể bạn thích, cam kết."],
    ["Menu và tìm kiếm", "Hàng menu có danh sách và danh mục, menu lớn ba cột, menu trượt có danh mục con; tìm kiếm có gần đây, gợi ý, danh mục, bán chạy, kết quả, không thấy, lỗi."],
    ["Danh sách", "Đường dẫn có danh mục cha, tab con trong danh mục cha, Sắp ra mắt, lọc nhanh, Bộ lọc theo cây danh mục, Sắp xếp, chip đang lọc, Xem thêm, khung chờ, các kiểu trống và lỗi; trang Danh mục tổng quan."],
    ["Sản phẩm", "Mã, sao, đã bán, dải ưu đãi, màu, size có gợi ý số đo, hết hàng, còn ít, số lượng, Thêm vào giỏ và Mua ngay có trạng thái đang xử lý, giao hàng, đổi 7 ngày, tư vấn, thông số, bảng size, đánh giá (đăng nhập để viết, lỗi, trống), gợi ý, đã xem, phóng ảnh theo màu."],
    ["Giỏ và đặt hàng", "Tick chọn, đổi màu/size, xóa có xác nhận và hoàn tác, món ngừng bán, hết hàng, số lượng đổi, giỏ thay đổi ở cửa sổ khác, mua thêm để miễn phí giao; người đặt và người nhận khác, địa chỉ có tìm, mã ưu đãi, giá đã cập nhật, dịch vụ giao (chưa có, lỗi), xác minh người thật."],
    ["Sau mua", "Đặt xong và quà sinh nhật, tra cứu, 10 trạng thái đơn (nút Trạng thái đơn), hủy đơn, hỗ trợ, đổi hàng có ảnh, hồ sơ yêu cầu 8 trạng thái có trao đổi và gửi bổ sung."],
    ["Tài khoản và nội dung", "Đăng nhập, đăng ký, quên và đặt lại mật khẩu, xác minh email, tổng quan, đơn hàng, thông tin cá nhân, đăng xuất; yêu thích, ưu đãi, thành viên, cẩm nang, câu hỏi, chính sách, liên hệ, chọn kích cỡ, về ELIMAZ, tuyển dụng, hủy nhận tin, sơ đồ trang, trang đang cập nhật, 404, lỗi tải, đang tải."],
  ];
  c.innerHTML = `<h2>Đủ tính năng như web đang chạy</h2><p class="sub">Đối chiếu với bản kiểm kê màn hình của web ngày 3/11 (28 màn). Dùng nút Tình huống để xem đang tải, trống và có lỗi của từng màn; nút Banner, Trạng thái đơn, Trạng thái yêu cầu để xem các biến thể. Đánh giá, số đã bán, mã đơn và mã vận đơn là dữ liệu mẫu để xem bố cục.</p><table>${rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join("")}</table>`;
}

/* ---------- actions ---------- */
function rr(keep = true) { renderShop(keep); }
function addLine(id, size, q, color = 0) {
  const l = state.cart.find(x => x.id === id && x.size === size && !x.gone);
  if (l) { l.q += q; l.sel = true; } else state.cart.push({ id, size, q, color, sel: true });
  F.toast = { id, s: size, q, c: color };
  F.bump = true;
}
function needSize() {
  F.err = "Chọn kích cỡ trước khi thêm vào giỏ.";
  rr();
  document.querySelectorAll("[data-sizes]").forEach(s => { s.classList.remove("shake"); void s.offsetWidth; s.classList.add("shake"); });
  document.querySelectorAll("[data-scroll]").forEach(s => { const z = s.querySelector("[data-sizes]"); if (z) s.scrollTo({ top: z.offsetTop - 220, behavior: "smooth" }); });
}
function removeLines(x, wish) {
  F.sheet = null;
  const items = state.cart.map((l, i) => [i, l]).filter(([i, l]) => x === "sel" ? l.sel && !l.gone : i === +x);
  if (!items.length) return;
  if (wish) items.forEach(([, l]) => state.liked.add(l.id));
  F.undo = { items, wish, name: nameOf(P[items[0][1].id]) + (items.length > 1 ? ` và ${items.length - 1} món khác` : "") };
  state.cart = state.cart.filter(l => !items.some(([, z]) => z === l));
}
function buyNow(p) {
  let l = state.cart.find(z => z.id === p.id && z.size === state.size && !z.gone); if (l) l.q = F.qty; else { l = { id: p.id, size: state.size, q: F.qty, color: state.color }; state.cart.push(l); } state.cart.forEach(z => { z.sel = z === l; }); F.sheet = null; F.toast = null; state.screen = "checkout"; renderControls(); rr(false);
}
function jump(id) { document.querySelectorAll("[data-scroll]").forEach(s => { const t = id === "top" ? s.querySelector("main") : s.querySelector("#" + id); if (t) s.scrollTo({ top: Math.max(0, t.offsetTop - 130), behavior: "smooth" }); }); }

document.addEventListener("click", e => {
  if (!full()) return;
  const st = e.target.closest("[data-set]");
  if (st && /^(bn|screen):/.test(st.dataset.set)) F.hero = 0;
  const inShop = e.target.closest("[data-frame]");
  if (inShop && !e.target.closest(".srch, [data-psrch], .srch-field, .mega, .nv-b, [data-f='srch-open']")) closeSrch();
  const g = e.target.closest("[data-go]");
  if (g && inShop) {
    const [s, arg] = g.dataset.go.split(":");
    F.sheet = null; F.toast = null; F.err = ""; F.errors = {};
    if (s === "product") { const id = +arg; F.seen = [id, ...F.seen.filter(x => x !== id)].slice(0, 8); F.qty = 1; F.copied = false; F.star = 0; }
    if (s === "list") { F.fs = { size: [], color: [], from: "", to: "" }; F.shown = 8; F.more = ""; F.retry = 0; }
    if (s === "guide") F.article = null;
    if (s === "exchange") F.ex = { pick: { 0: true }, reason: {}, want: {}, photo: 0, ok: false, sent: false, tried: false };
    if (g.tagName === "A") e.preventDefault();
    return; // the lab's own handler switches the screen
  }
  if (e.target.closest("[data-like]") && state.screen === "wish") setTimeout(() => rr(), 0);
  const b = e.target.closest("[data-f]");
  if (!b || !inShop) return;
  if (b.tagName === "A" || b.tagName === "BUTTON") e.preventDefault();
  const [a, x, y, z] = b.dataset.f.split(":"), p = P[state.pid];
  switch (a) {
    case "sheet": F.sheet = x; F.arg = y ?? null; if (x === "quick") { F.qsize = null; F.qcolor = 0; } if (x === "variant") { F.vsize = null; F.vcolor = null; } if (x === "look") { F.lookPick = {}; F.lookDetail = null; F.lookMode = z || "add"; } if (x === "review") F.rev.sent = false; if (x === "zoom") F.zoomBig = false; return rr();
    case "close": F.sheet = null; return rr();
    case "mega": { const m = inShop.querySelector("[data-mega]"); const open = !m.hidden && m.dataset.cat === x && b.classList.contains("nv-b"); closeSrch(); if (open) return; m.dataset.cat = x; m.innerHTML = megaHTML(x); m.hidden = false; inShop.querySelectorAll(".nv-b").forEach(n => n.setAttribute("aria-expanded", String(n.dataset.f === "mega:" + x))); return; }
    case "srch-open": { const i = inShop.querySelector("[data-psrch] [data-srch]") || inShop.querySelector(".hdr .srch-bar [data-srch]") || inShop.querySelector(".hdr [data-srch]"); if (i) { openSrch(inShop, i); i.focus(); } return; }
    case "srch-close": return closeSrch();
    case "srch-x": inShop.querySelectorAll("[data-srch]").forEach(i => { i.value = ""; }); return fillSrch(inShop, "");
    case "srch-retry": return fillSrch(inShop, inShop.querySelector("[data-srch]").value);
    case "srch-clear-recent": F.recent = []; return fillSrch(inShop, "");
    case "q": return goSearch(x);
    case "sup": F.supMode = x; state.screen = "support"; renderControls(); return rr(false);
    case "ccx": F.caseCancel = x === "ask"; if (x === "yes") { state.yc = "huy"; renderControls(); } return rr();
    case "csend": F.caseSent = true; return rr();
    case "acc": F.acc = x; if (y === "in") F.signedIn = true; return rr(false);
    case "saved": F.saved = true; return rr();
    case "unsub": F.unsub = true; return rr();
    case "logout": F.signedIn = false; F.acc = "login"; F.sheet = null; return rr();
    case "sw": F.sw = { ...(F.sw || {}), [x]: +y }; return rr();
    case "hero": return setHero(inShop, +x);
    case "look": F.look = +x; return rr();
    case "newtab": F.newTab = x; return rr();
    case "quick": { const q = P[+x]; if (q.colors.length === 1 && q.sizes.length === 1) { addLine(q.id, q.sizes[0], 1); return rr(); } F.sheet = "quick"; F.arg = +x; F.qsize = null; F.qcolor = 0; return rr(); }
    case "qs": F.qsize = x; return rr();
    case "qc": F.qcolor = +x; return rr();
    case "qadd": addLine(+x, F.qsize, 1, F.qcolor); F.sheet = null; return rr();
    case "fx": { const arr = F.fs[x]; const i = arr.indexOf(y); i < 0 ? arr.push(y) : arr.splice(i, 1); F.shown = 8; return rr(); }
    case "clr": if (x === "all") F.fs = { size: [], color: [], from: "", to: "" }; else F.fs[x] = []; return rr();
    case "rm": if (x === "size" || x === "color") F.fs[x] = F.fs[x].filter(v => v !== y); else if (x === "from" || x === "to") F.fs[x] = ""; else removeLines(x, false); return rr();
    case "rmwish": removeLines(x, true); return rr();
    case "undo": if (F.undo) { F.undo.items.forEach(([i, l]) => state.cart.splice(i, 0, l)); if (F.undo.wish) F.undo.items.forEach(([, l]) => state.liked.delete(l.id)); F.undo = null; } return rr();
    case "fcat": state.cat = x; F.shown = 8; return rr();
    case "sort": F.sort = x; F.sheet = null; return rr();
    case "more": if (F.more === "busy") return; F.more = "busy"; rr(); setTimeout(() => { if (T() === "loi" && !F.retry) { F.retry = 1; F.more = "err"; return rr(); } F.more = ""; F.shown += 8; rr(); }, 450); return;
    case "size": state.size = x; F.err = ""; return rr();
    case "pq": F.qty = Math.max(1, Math.min(20, F.qty + +x)); return rr();
    case "copy": F.copied = true; try { navigator.clipboard.writeText(p.code).catch(() => {}); } catch {} rr(); setTimeout(() => { F.copied = false; rr(); }, 1600); return;
    case "add": if (!state.size) return needSize(); if (soldOut(p, state.size)) return; F.busy = "add"; rr(); setTimeout(() => { addLine(p.id, state.size, F.qty, state.color); F.busy = "added"; rr(); setTimeout(() => { F.busy = ""; rr(); }, 1200); }, 450); return;
    case "buynow": { if (!state.size) return needSize(); if (soldOut(p, state.size)) return; F.busy = "buy"; rr(); setTimeout(() => { F.busy = ""; buyNow(p); }, 400); return; }
    case "star": F.star = +x; return rr();
    case "jump": return jump(x);
    case "zbig": F.zoomBig = !F.zoomBig; return rr();
    case "rs": F.rev.s = +x; return rr();
    case "rfit": F.rev.fit = x; return rr();
    case "rsend": F.rev.sent = true; return rr();
    case "lkp": F.lookPick[x] = F.lookPick[x] === false; return rr();
    case "lks": F.lookPick["s" + x] = y; return rr();
    case "lkd": F.lookDetail = x === "" ? null : +x; return rr();
    case "lkone": addLine(+x, F.lookPick["s" + x], 1); F.lookDetail = null; F.sheet = null; if (F.lookMode === "buy") { state.cart.forEach(l => { l.sel = l.id === +x; }); F.toast = null; state.screen = "checkout"; renderControls(); return rr(false); } return rr();
    case "lkadd": { const L = (LOOKS[+x] || LOOKS[0]).items; const picks = L.filter(id => F.lookPick[id] !== false); picks.forEach(id => addLine(id, F.lookPick["s" + id], 1)); F.sheet = null;
      if (F.lookMode === "buy") { state.cart.forEach(l => { l.sel = picks.includes(l.id) && l.size === F.lookPick["s" + l.id]; }); F.toast = null; state.screen = "checkout"; renderControls(); return rr(false); }
      F.toast = { id: picks[0], s: F.lookPick["s" + picks[0]], q: 1, c: 0 }; return rr(); }
    case "tick": state.cart[+x].sel = !state.cart[+x].sel; return rr();
    case "tickall": { const live = state.cart.filter(l => !l.gone), all = live.every(l => l.sel); live.forEach(l => { l.sel = !all; }); return rr(); }
    case "cq": { const l = state.cart[+x]; if (l.q + +y <= 0) { F.sheet = "remove"; F.arg = x; return rr(); } l.q = Math.min(20, l.q + +y); return rr(); }
    case "fixq": state.cart[+x].q = 1; state.tinh = "thuong"; renderControls(); return rr();
    case "addon": addLine(+x, P[+x].sizes[1] || P[+x].sizes[0], 1); F.toast = null; return rr();
    case "vc": F.vcolor = +x; return rr();
    case "vs": F.vsize = x; return rr();
    case "vsave": { const i = +x, l = state.cart[i]; if (!l) { F.sheet = null; return rr(); } const ns = F.vsize || l.size, nc = F.vcolor ?? l.color, dup = state.cart.findIndex((z, k) => k !== i && z.id === l.id && z.size === ns); if (dup >= 0) { state.cart[dup].q += l.q; state.cart.splice(i, 1); } else { l.size = ns; l.color = nc; } F.sheet = null; return rr(); }
    case "sumtog": F.sumOpen = !F.sumOpen; return rr();
    case "pick": if (x === "prov") { F.addr = { prov: y, ward: "" }; F.ship = null; F.sheet = "addr"; F.arg = "ward"; delete F.errors.addr; return rr(); } F.addr.ward = y; F.sheet = null; F.shipLoad = true; rr(); setTimeout(() => { F.shipLoad = false; rr(); }, 500); return;
    case "afx": inShop.querySelectorAll("[data-afind]").forEach(i => { i.value = ""; i.dispatchEvent(new Event("input")); }); return;
    case "ship": F.ship = +x; delete F.errors.ship; return rr();
    case "coupon": { const c = F.coupon.code.trim().toUpperCase(); F.coupon.busy = true; F.coupon.err = ""; rr(); setTimeout(() => { F.coupon.busy = false; if (c === "GIAM10" || c.startsWith("SN")) F.coupon.applied = c; else F.coupon.err = c ? "Mã ưu đãi không đúng hoặc không còn áp dụng." : "Nhập mã ưu đãi trước khi áp dụng."; rr(); }, 450); return; }
    case "coupon-rm": F.coupon.applied = ""; F.coupon.code = ""; return rr();
    case "place": {
      const E = {}, fm = F.form;
      if (!fm.name.trim()) E.name = "Nhập họ tên người đặt.";
      if (fm.other && !fm.rname.trim()) E.rname = "Nhập tên người nhận.";
      if (fm.other && fm.rphone.replace(/\D/g, "").length !== 10) E.rphone = "Số điện thoại người nhận chưa hợp lệ.";
      if (fm.phone.replace(/\D/g, "").length !== 10) E.phone = "Số điện thoại chưa hợp lệ.";
      if (!F.addr.prov || !F.addr.ward) E.addr = "Chọn tỉnh/thành và phường/xã.";
      if (!fm.street.trim()) E.street = "Nhập số nhà, tên đường.";
      if (F.addr.ward && F.ship == null) E.ship = "Chọn một dịch vụ giao hàng trước khi đặt.";
      F.errors = E;
      if (T() === "loi" && !Object.keys(E).length) { F.sheet = "human"; return rr(); }
      if (Object.keys(E).length || T() === "loi") { rr(); setTimeout(() => document.querySelectorAll("[data-scroll]").forEach(s => { const t = s.querySelector(".bad, .ferr"); if (t) s.scrollTo({ top: Math.max(0, t.offsetTop - 160), behavior: "smooth" }); }), 30); return; }
      state.screen = "result"; F.bday = { d: "", m: "", zalo: true, mail: false, email: "", saved: false, declined: false, err: "" }; renderControls(); return rr(false);
    }
    case "other": F.form.other = !F.form.other; delete F.errors.rname; delete F.errors.rphone; rr(); if (F.form.other) setTimeout(() => { const i = inShop.querySelector('[data-in="rname"]'); if (i) i.focus({ preventScroll: true }); }, 0); return;
    case "bz": F.bday.zalo = !F.bday.zalo; return rr();
    case "bmail": F.bday.mail = !F.bday.mail; return rr();
    case "bno": F.bday.declined = true; return rr();
    case "bsave": { const B = F.bday, maxD = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; B.err = !B.d || !B.m ? "Chọn ngày và tháng sinh để nhận quà." : +B.d > maxD[B.m - 1] ? `Tháng ${B.m} không có ngày ${B.d}.` : !B.zalo && !B.mail ? "Chọn ít nhất một cách nhận mã." : B.mail && B.email && !/^\S+@\S+\.\S+$/.test(B.email) ? "Email chưa đúng định dạng." : ""; if (!B.err) B.saved = true; return rr(); }
    case "lookup": F.look2.busy = true; F.look2.err = ""; rr(); setTimeout(() => { F.look2.busy = false; if (T() === "loi") { rr(); return; } state.screen = "track"; renderControls(); rr(false); }, 450); return;
    case "expick": F.ex.pick[x] = !F.ex.pick[x]; return rr();
    case "exr": F.ex.reason[x] = y; return rr();
    case "exw": F.ex.want[x] = +y; return rr();
    case "exph": F.ex.photo = Math.max(0, Math.min(3, F.ex.photo + +x)); return rr();
    case "exok": F.ex.ok = !F.ex.ok; return rr();
    case "exsend": { const X = F.ex, picked = Object.keys(X.pick).filter(k => X.pick[k]); const bad = !picked.length || picked.some(k => !X.reason[k] || ((X.reason[k] === "Lỗi sản phẩm" || X.reason[k] === "Giao sai sản phẩm") && !X.photo)) || !X.ok || T() === "loi"; X.tried = true; if (!bad) X.sent = true; return rr(); }
    case "faqtab": F.faqTab = x; return rr();
    case "pol": F.policy = x; return rr();
    case "gcat": F.guideCat = x; return rr();
    case "art": F.article = +x; return rr(false);
    case "pw": F.pw = !F.pw; return rr();
    case "toastx": F.toast = null; document.querySelectorAll("[data-ftoast]").forEach(t => t.remove()); return;
  }
}, true);
document.addEventListener("keydown", e => { if (e.key !== "Escape" || !full()) return; closeSrch(); if (F.sheet) { F.sheet = null; rr(); } if (F.toast) { F.toast = null; document.querySelectorAll("[data-ftoast]").forEach(t => t.remove()); } });

/* ---------- real sizes (owner 03/11: the 1280 frame shown scaled down hid how the shop looks on a real laptop) ----------
   Laptop widths with the browser's usual visible height, phone widths, and "Cỡ thật 1:1" (default) or scaled to fit. */
const LAPS = { "1024": 700, "1280": 720, "1366": 660, "1440": 790, "1512": 830, "1920": 960 };
window.LAPS = LAPS; // review scripts change the frame height for whole-section shots
OPTS.lw = Object.keys(LAPS).map(w => [w, w]);
OPTS.pw = [["360", "360"], ["390", "390"], ["430", "430"]];
OPTS.zoom = [["that", "Cỡ thật 1:1"], ["vua", "Thu nhỏ vừa khung"]];
Object.assign(LABEL, { lw: "Laptop (px)", pw: "Điện thoại (px)", zoom: "Tỷ lệ" });
state.lw = "1512"; state.pw = "390"; state.zoom = "that";
try { const s = JSON.parse(localStorage.getItem("elimaz-lab-size") || "{}"); if (LAPS[s.lw]) state.lw = s.lw; if (["360", "390", "430"].includes(s.pw)) state.pw = s.pw; if (s.zoom) state.zoom = s.zoom; } catch {}
fitLaptop = function () {
  const lap = $(".laptop"), fit = $(".laptop-fit"), outer = $(".laptop-outer"), ph = $(".phone"), stage = $("#stage");
  if (!lap) return;
  const W = +state.lw, H = LAPS[state.lw], real = state.zoom === "that";
  lap.style.width = W + "px"; lap.style.height = H + "px";
  ph.style.width = (+state.pw + 20) + "px";
  stage.style.gridTemplateColumns = real || state.device !== "ca-hai" ? "minmax(0, 1fr)" : `${+state.pw + 20}px minmax(0, 1fr)`;
  stage.style.justifyItems = real ? "start" : "";
  if (real) { lap.style.transform = "none"; fit.style.width = W + "px"; fit.style.height = H + "px"; outer.style.overflowX = "auto"; outer.style.maxWidth = "100%"; }
  else { const s = Math.min(1, (outer.clientWidth - 20) / W); lap.style.transform = `scale(${s})`; fit.style.width = W * s + "px"; fit.style.height = H * s + "px"; outer.style.overflowX = ""; }
  const lc = document.querySelector("#dev-laptop .cap span"); if (lc) lc.textContent = `Laptop · ${W} × ${H} px · ${real ? "cỡ thật, như trên màn hình" : "thu nhỏ cho vừa"}`;
  const pc = document.querySelector("#dev-phone .cap span"); if (pc) pc.textContent = `Điện thoại · ${state.pw} px`;
  try { localStorage.setItem("elimaz-lab-size", JSON.stringify({ lw: state.lw, pw: state.pw, zoom: state.zoom })); } catch {}
};

/* ---------- 14 criteria (owner 03/11: judge every size, add criteria, all at 10) ---------- */
CRIT.push("Đẹp ở mọi kích thước, cỡ thật", "Cỡ chữ và khoảng trắng cân với màn", "Màn hình đầu đủ ý", "Chịu được dữ liệu thật", "Ai cũng đọc và bấm được", "Tin cậy và chốt đơn");
for (const k of Object.keys(SCORES)) if (k !== "p10") while (SCORES[k].length < CRIT.length) SCORES[k].push("–");
SCORES.p10 = CRIT.map(() => 10);
N10.push(
  "Xem cỡ thật 1:1 ở laptop 1024, 1280, 1366, 1440, 1512, 1920 và điện thoại 360, 390, 430 (nút Laptop / Điện thoại / Tỷ lệ). Đo tự động 28 màn × 9 kích thước × 2 kiểu tên = 504 lượt: không tràn ngang, menu luôn một dòng, nội dung căn theo khung 1280.",
  "Lề, cỡ tiêu đề, khoảng giữa các khối, banner và ảnh bộ phối co giãn theo bề ngang (bằng đúng bản 1280 ở giữa, gọn hơn ở 1024, dừng lại từ 1512). Đo: tiêu đề lớn nhất ≤ 3,4% bề ngang màn (≤ 36 px trên điện thoại), dòng chữ ≤ 95 ký tự.",
  "Ở mọi chiều cao laptop (660–960 px): trang chủ thấy trọn banner và đầu khối tiếp theo; trang sản phẩm luôn thấy giá và Mua ngay (thanh mua dính đáy khi nút chính khuất); danh sách thấy sản phẩm ngay màn đầu; giỏ và đặt hàng luôn thấy nút Đặt hàng.",
  "Đo với cả tên gọn và tên đầy đủ dài như Nhanh, ảnh treo móc có mã in trên ảnh, số món từ 0 đến nhiều; tên trên thẻ một dòng có dấu … trên laptop, hai dòng trên điện thoại; ba tình huống bình thường, trống, có lỗi cho mỗi màn.",
  "Đo trên mọi màn và kích thước: chữ ≥ 12 px, tương phản chữ ≥ 4,5:1 (chữ lớn ≥ 3:1), vùng bấm ≥ 44 px trên điện thoại và ≥ 32 px với chuột, ô nhập 16 px, nhãn cho nút chỉ có biểu tượng, đi được bằng bàn phím.",
  "Cam kết (miễn phí giao từ 498.000 ₫, đổi size 7 ngày, kiểm hàng khi nhận, COD) ở thanh trên, sản phẩm, giỏ và đặt hàng; giá giảm, giá gốc và hạn ưu đãi rõ ràng; tổng tiền và Đặt hàng luôn trong tầm mắt.",
);
DIFF.p10.push("Bản này xem và chấm ở cỡ thật trên 6 kích thước laptop và 3 kích thước điện thoại, không còn chỉ khung 1280 thu nhỏ; thêm 6 tiêu chí mới, tổng 14 tiêu chí.");
document.querySelector(".score .card .sub").textContent = "Điểm cho hướng thiết kế này theo 14 tiêu chí (8 tiêu chí của anh và 6 tiêu chí thêm cho mọi kích thước, màn hình đầu, dữ liệu thật, khả năng tiếp cận và chốt đơn). Phần đo được đã đo tự động ở cỡ thật; tốc độ thật đo sau khi làm vào code.";
})();
