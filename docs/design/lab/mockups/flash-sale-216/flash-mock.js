/*
 * Task 216 — flash sale mockup layer (NOT shipped code). shoot.mjs injects this file and flash-mock.css into pages of
 * the running dev site (fixture data) and calls window.FM.* to draw one state. Hard data below: long names, 1 / 4 / 12
 * pieces, low stock, sold out. Task 217 codes the approved result in React; nothing here is imported by the app.
 */
(() => {
	const fmt = (n) => n.toLocaleString("vi-VN") + " ₫";
	const pct = (it) => Math.round((1 - it.sale / it.list) * 100);
	const BOLT =
		'<svg viewBox="0 0 24 24"><path d="M14.2 1.8 4.6 13.4c-.3.4 0 .9.5.9h5.4l-1.7 7.6c-.1.6.6.9 1 .4l9.6-11.6c.3-.4 0-.9-.5-.9h-5.4l1.7-7.6c.1-.6-.6-.9-1-.4Z" fill="currentColor"/></svg>';
	const ARROW =
		'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
	const INFO =
		'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>';
	const CLOSE =
		'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

	// Twelve pieces of one sale. The first one has the deepest discount (the laptop feature card).
	const LONG =
		"Set Bộ Nữ Công Sở Áo Tay Ngắn Cổ Sơ Mi Phối Trắng Kết Hợp Chân Váy Xếp Ly Dài Màu Ghi Cao Cấp";
	const ITEMS = [
		{ name: "Chân váy chữ A xòe", list: 499000, sale: 299000, sold: 18, total: 30 },
		{ name: LONG, list: 889000, sale: 699000, sold: 27, total: 30, low: true },
		{ name: "Sơ mi cổ đức EA26.147", list: 399000, sale: 299000, sold: 20, total: 20, out: true },
		{ name: "Quần suông trơn", list: 499000, sale: 379000, sold: 6, total: 40 },
		{ name: "Sơ mi cổ đức màu nâu", list: 399000, sale: 319000, sold: 12, total: 25 },
		{ name: "Sơ mi cổ sen màu be", list: 399000, sale: 319000, sold: 9, total: 25 },
		{ name: "Quần suông khóa sườn", list: 499000, sale: 399000, sold: 3, total: 20 },
		{ name: "Sơ mi cổ đức dài tay họa tiết hoa hồng phối nơ cổ", list: 399000, sale: 299000, sold: 15, total: 20 },
		{ name: "Chân váy dáng dài cạp cao", list: 499000, sale: 399000, sold: 1, total: 15 },
		{ name: "Sơ mi cổ đức EA26.147 bản tay lửng", list: 399000, sale: 319000, sold: 4, total: 10 },
		{ name: "Quần suông trơn ống rộng cạp cao", list: 499000, sale: 399000, sold: 0, total: 10 },
		{ name: "Chân váy chữ A xòe màu đen", list: 499000, sale: 349000, sold: 2, total: 10 },
	];

	const cells = (hms) =>
		'<span class="hfs-cells" aria-hidden="true">' +
		hms
			.split(":")
			.map((n, i) => `<span>${i ? "<i>:</i>" : ""}<b>${n}</b></span>`)
			.join("") +
		"</span>";
	const clock = (label, hms, days) =>
		`<div class="hfs-clock" role="timer"><span class="hfs-cl">${label}</span>${days ? `<span class="hfs-days">${days}</span>` : ""}${cells(hms)}</div>`;
	const title = (best, name = "11.11") =>
		`<h2 class="hfs-t"><span class="hfs-bolt" aria-hidden="true">${BOLT}</span><em>Flash sale</em><span class="hfs-dot" aria-hidden="true"></span><span class="hfs-pn">${name}</span>${best ? `<span class="hfs-chip">−${best}%</span>` : ""}</h2>`;

	function soldLine(it, phase) {
		if (phase === "upcoming")
			return `<div class="fs-sold"><span class="fs-lab"><b>${it.total} suất</b></span></div>`;
		if (phase === "ended") return "";
		const w = Math.round((it.sold / it.total) * 100);
		const left = it.total - it.sold;
		const lab = it.out
			? `<b>Hết suất</b>`
			: it.low
				? `Sắp hết · còn ${left}`
				: `Đã bán <b>${it.sold}/${it.total}</b>`;
		return `<div class="fs-sold"><div class="fs-bar"><i style="width:${w}%"></i></div><span class="fs-lab">${lab}</span></div>`;
	}

	/** Real product cards on the page, with a photo, used as templates. */
	function templates() {
		const all = [...document.querySelectorAll("article.pc.product-card")].filter(
			(c) => c.querySelector(".im img") && !c.closest(".fs-row, .fs-grid"),
		);
		if (!all.length) throw new Error("no product cards on this page");
		return all;
	}
	function card(tpl, it, phase) {
		const c = tpl.cloneNode(true);
		c.classList.add("fs-card");
		if (it.out && phase === "running") c.classList.add("is-out");
		if (it.low && phase === "running") c.classList.add("is-low");
		if (phase === "ended") c.classList.add("is-ended");
		c.querySelectorAll(".quick-add, .sw-float, .tagd, .tagn, .ctag").forEach((e) => e.remove());
		const a = c.querySelector(".nm a");
		if (a) a.textContent = it.name;
		const im = c.querySelector(".im");
		if (phase !== "ended") im.insertAdjacentHTML("beforeend", `<span class="tagd">−${pct(it)}%</span>`);
		if (it.out && phase === "running")
			im.insertAdjacentHTML("beforeend", '<span class="fs-out-tag">Hết suất</span>');
		c.querySelector(".pr").innerHTML =
			phase === "ended"
				? `<span class="money">${fmt(it.list)}</span>`
				: `<span class="money">${fmt(it.sale)}</span> <s class="was">${fmt(it.list)}</s>`;
		c.querySelector(".pr").insertAdjacentHTML("afterend", soldLine(it, phase));
		return c;
	}
	function feature(tpl, it, phase) {
		const src = tpl.querySelector(".im img").currentSrc || tpl.querySelector(".im img").src;
		const btn =
			phase === "upcoming"
				? '<button class="btn btn-buy" disabled>Mở bán lúc 20:00</button>'
				: phase === "ended"
					? '<a class="btn btn-line" href="#">Xem sản phẩm</a>'
					: '<a class="btn btn-buy" href="#">Mua ngay</a>';
		return `<article class="fs-feat${phase === "ended" ? " is-ended" : ""}"><div class="ph"><img src="${src}" alt="">${phase === "ended" ? "" : `<span class="tagd">−${pct(it)}%</span>`}</div>
			<div class="in">${phase === "ended" ? "" : '<span class="fs-tag">Giảm sâu nhất</span>'}<h3>${it.name}</h3>
			<div class="fs-fp"><span class="money">${fmt(phase === "ended" ? it.list : it.sale)}</span>${phase === "ended" ? "" : `<s class="was">${fmt(it.list)}</s>`}</div>
			${phase === "ended" ? "" : `<span class="fs-save">Tiết kiệm ${fmt(it.list - it.sale)}</span>`}
			${soldLine(it, phase)}
			${phase === "ended" ? "" : '<p class="fs-lim">Mỗi khách tối đa 1 suất</p>'}
			${btn}</div></article>`;
	}

	/** Home: replaces the current strip under the banner with the new block right after the banner frame. */
	function home({ phase = "running", count = 4 } = {}) {
		document.querySelectorAll(".home-flash-strip, .hfs").forEach((e) => e.remove());
		const top = document.querySelector(".home-top");
		if (phase === "none") return;
		const tpls = templates();
		const items = ITEMS.slice(0, count);
		const best = Math.max(...items.map(pct));
		const right =
			phase === "running"
				? clock("Kết thúc sau", "05:12:40")
				: phase === "upcoming"
					? clock("Bắt đầu sau", "01:45:20")
					: phase === "ended"
						? '<span class="fs-state">Đã kết thúc</span>'
						: '<span class="fs-state">Tạm ngưng</span>';
		const all = `<a class="hfs-all" href="#">Xem tất cả${count > 4 ? ` (${count})` : ""} ${ARROW}</a>`;
		let body;
		if (phase === "paused")
			body = `<div class="fs-note" role="status">${INFO}<span>Flash sale đang tạm ngưng, ELIMAZ đang kết nối lại. Các sản phẩm khác vẫn đặt hàng bình thường.</span></div>`;
		else
			body =
				`<p class="fs-rule">${
					phase === "ended"
						? "Đợt đã kết thúc. Giá dưới đây là giá thường."
						: phase === "upcoming"
							? "Mở bán lúc 20:00 hôm nay · Mỗi khách tối đa 1 suất mỗi món"
							: "Mỗi khách 1 suất mỗi món · Mua ngay, không qua giỏ"
				}</p><div class="fs-row">${feature(tpls[0], items[0], phase)}</div>`;
		const sec = document.createElement("section");
		sec.className = "sec wrapx fs-home";
		sec.setAttribute("aria-label", "Flash sale");
		sec.innerHTML = `<div class="fs-box"><div class="fs-h">${title(phase === "paused" || phase === "ended" ? 0 : best)}${right}${phase === "paused" ? "" : all}</div>${body}</div>`;
		top.after(sec);
		const row = sec.querySelector(".fs-row");
		if (row)
			items.forEach((it, i) => {
				const c = card(tpls[i % tpls.length], it, phase);
				if (i === 0) c.classList.add("fs-dup");
				row.append(c);
			});
	}

	/** Flash sale page (from "Xem tất cả"): all pieces of the running sale, then the next sale if one is scheduled. */
	function page({ count = 12 } = {}) {
		const tpls = templates();
		const main = document.querySelector("main .page-view") || document.querySelector("main");
		const items = ITEMS.slice(0, count);
		const best = Math.max(...items.map(pct));
		const wrap = document.createElement("div");
		wrap.className = "wrapx fs-page";
		wrap.innerHTML = `<nav class="crumbs" aria-label="Đường dẫn"><a href="/">Trang chủ</a> / <span>Flash sale</span></nav>
			<header class="fs-page-h"><h1 class="h-disp"><span class="hfs-bolt" aria-hidden="true">${BOLT}</span><em>Flash sale</em> 11.11</h1>
			<span class="hfs-chip">−${best}%</span>${clock("Kết thúc sau", "05:12:40")}
			<p class="fs-rule">${count} món · Mỗi khách tối đa 1 suất mỗi món · Mua ngay, không qua giỏ hàng</p></header>
			<div class="fs-grid"></div>
			<h2 class="fs-sub">Sắp diễn ra · 00:00 ngày 12/12</h2><div class="fs-grid fs-next"></div>`;
		main.replaceChildren(wrap);
		const grid = wrap.querySelector(".fs-grid");
		items.forEach((it, i) => grid.append(card(tpls[i % tpls.length], it, "running")));
		const next = wrap.querySelector(".fs-next");
		ITEMS.slice(3, 7).forEach((it, i) => next.append(card(tpls[(i + 3) % tpls.length], it, "upcoming")));
	}

	/** Product page buy box. phase: running | upcoming | out | limit | paused. */
	function pdp({ phase = "running", long = false } = {}) {
		const it = { ...ITEMS[0] };
		if (long) {
			const h1 = document.querySelector("#product-title");
			if (h1) h1.textContent = LONG;
		}
		// Size XL chosen.
		document.querySelectorAll(".size-choices button").forEach((b) => {
			const on = b.textContent.trim() === "XL";
			b.setAttribute("aria-pressed", String(on));
			b.classList.toggle("on", on);
		});
		const pick = document.querySelector(".pick-none");
		if (pick) pick.outerHTML = "<strong>XL</strong>";
		const price = document.querySelector(".pinfo .product-price");
		const row = document.querySelector(".pinfo .buy-row");
		const now = row.querySelector(".buy-now");
		const note = (html, err) => {
			row.closest(".buybox").insertAdjacentHTML("afterend", `<p class="fs-buy-note${err ? " is-err" : ""}">${html}</p>`);
		};
		const head = (label, right) =>
			`<div class="fs-pdp-h"><b><span class="hfs-bolt" aria-hidden="true">${BOLT}</span>${label}</b>${right}</div>`;
		if (phase === "paused") {
			// The flash panel is replaced by one line; the regular price and buttons work as today.
			price.insertAdjacentHTML(
				"afterend",
				`<div class="fs-note" role="status" style="margin-top:10px">${INFO}<span>Flash sale đang tạm ngưng. Bạn vẫn mua được sản phẩm này với giá thường.</span></div>`,
			);
			price.innerHTML = `<span class="money">${fmt(it.list)}</span>`;
			return;
		}
		if (phase === "out") {
			price.outerHTML = `<div class="price product-price"><span class="money">${fmt(it.list)}</span></div>
			<div class="fs-pdp is-out">${head("Flash sale · Hết suất", clock("Kết thúc sau", "05:12:40"))}
			<div class="fs-sold"><div class="fs-bar"><i style="width:100%"></i></div><span class="fs-lab">Đã bán <b>30/30</b> suất giá ${fmt(it.sale)}</span></div>
			<p class="fs-pdp-note">Có thể mở lại nếu người giữ suất không hoàn tất trong 10 phút. Bạn vẫn mua được với giá thường ở dưới.</p></div>`;
			return;
		}
		if (phase === "limit") {
			price.outerHTML = `<div class="price product-price"><span class="money">${fmt(it.list)}</span></div>
			<div class="fs-pdp is-out">${head("Flash sale", clock("Kết thúc sau", "05:12:40"))}
			<p class="fs-pdp-note"><b>Bạn đã mua đủ số lượng cho phép</b> (1 suất giá ${fmt(it.sale)} cho món này). Bạn vẫn mua thêm được với giá thường ở dưới.</p></div>`;
			return;
		}
		const right =
			phase === "upcoming" ? clock("Bắt đầu sau", "01:45:20") : clock("Kết thúc sau", "05:12:40");
		const sold =
			phase === "upcoming"
				? `<p class="fs-lim"><b>${it.total} suất</b> · Mỗi khách tối đa 1 suất</p>`
				: `<div class="fs-sold"><div class="fs-bar"><i style="width:${Math.round((it.sold / it.total) * 100)}%"></i></div><span class="fs-lab">Đã bán <b>${it.sold}/${it.total}</b> · còn ${it.total - it.sold} suất · mỗi khách tối đa 1</span></div>`;
		price.outerHTML = `<div class="fs-pdp price product-price sale-price">${head("Flash sale", right)}
			<div><span class="money sale">${fmt(it.sale)}</span> <span class="pd-was"><s class="was">${fmt(it.list)}</s><span class="pct discount-pill">−${pct(it)}%</span></span></div>
			${sold}</div>`;
		// Photo badge follows the flash discount.
		document.querySelectorAll("main span, main b").forEach((e) => {
			if (!e.closest(".pinfo") && /^−\d+%$/.test(e.textContent.trim())) e.textContent = `−${pct(it)}%`;
		});
		row.classList.add("fs-one");
		// Flash: one piece per shopper by default, so no quantity stepper.
		const qc = document.querySelector(".quantity-control");
		if (qc) qc.outerHTML = '<span class="fs-qty">1 suất</span>';
		if (phase === "upcoming") {
			now.disabled = true;
			now.textContent = "Mở bán lúc 20:00";
			note("Giá flash chỉ áp dụng khi đợt mở. Trước giờ mở, giá thường là " + fmt(it.list) + ".");
		} else {
			now.textContent = "Mua ngay giá flash";
			note("Món flash sale được đặt riêng, không qua giỏ hàng và không dùng kèm mã giảm giá.");
		}
		// Phone bottom buy bar: same single button.
		document.querySelectorAll(".dock2 .btn-line-buy, .pdock .btn-line-buy").forEach((b) => (b.style.display = "none"));
		document.querySelectorAll(".dock2 .btn-buy, .pdock .btn-buy").forEach((b) => {
			b.textContent = phase === "running" ? "Mua ngay giá flash" : now.textContent;
			if (phase !== "running") b.disabled = true;
		});
		document.querySelectorAll(".dock2 .money, .pdock .money").forEach((m) => (m.textContent = fmt(it.sale)));
	}

	/** Phone-number sheet after "Mua ngay giá flash". kind: phone | error | busy | soldout | limit | fast. */
	function sheet({ kind = "phone", wide = false, long = false } = {}) {
		const it = ITEMS[0];
		const img = document.querySelector(".pgallery img, .product-gallery img, main img");
		const src = img ? img.currentSrc || img.src : "";
		const name = long ? LONG : document.querySelector("#product-title")?.textContent || it.name;
		const field = (err) =>
			`<label class="l" for="fs-phone">Số điện thoại</label><input id="fs-phone" class="inp${err ? " err" : ""}" type="tel" inputmode="tel" value="${kind === "phone" ? "" : err ? "091234" : "0912345678"}" placeholder="Ví dụ: 0912345678">
			${err ? '<em class="ferr">Số điện thoại cần đủ 10 số, bắt đầu bằng 0.</em>' : ""}`;
		let body = `<div class="oi"><span class="th"><img src="${src}" alt=""></span><span><b>${name}</b><small>Xanh than · Size XL · 1 suất</small></span><span class="p"><span class="money">${fmt(it.sale)}</span><s class="was">${fmt(it.list)}</s></span></div>`;
		let foot;
		if (kind === "phone" || kind === "error") {
			body += field(kind === "error") + '<p class="fine">Dùng để giữ suất và để shop gọi xác nhận đơn. Suất được giữ 10 phút cho bạn điền địa chỉ.</p>';
			foot = '<button class="btn btn-buy wide">Giữ suất</button>';
		} else if (kind === "busy") {
			body += field(false) +
				'<div class="fs-try" role="status"><b>Đang đông, đang thử lại… 3 giây</b><span class="muted">Lần thử 2/5. Bạn không cần bấm lại, hệ thống tự thử lại và không đặt trùng.</span><div class="fs-bar"><i style="width:40%"></i></div></div>';
			foot = '<button class="btn btn-buy wide" disabled><span class="fs-spin" aria-hidden="true"></span> Đang thử lại…</button>';
		} else if (kind === "soldout") {
			body += '<div class="fs-res" role="alert"><b>Vừa hết suất</b><span>Có thể mở lại nếu người giữ suất không hoàn tất trong 10 phút. Bạn vẫn mua được với giá thường.</span></div>';
			foot = '<button class="btn btn-line">Đóng</button><button class="btn btn-buy">Mua giá thường</button>';
		} else if (kind === "limit") {
			body += '<div class="fs-res" role="alert"><b>Bạn đã mua đủ số lượng cho phép</b><span>Mỗi khách mua tối đa 1 suất cho món này trong đợt flash sale.</span></div>';
			foot = '<button class="btn btn-line wide">Đóng</button>';
		} else if (kind === "fast") {
			body += field(false) + '<div class="fs-res" role="alert"><b>Thao tác quá nhanh</b><span>Vui lòng đợi vài giây rồi bấm lại.</span></div>';
			foot = '<button class="btn btn-buy wide">Giữ suất</button>';
		}
		const kindCls = wide ? "k-dialog" : "k-sheet";
		const html = `<div class="scrim dialog-overlay" style="position:fixed;inset:0;z-index:80"></div>
			<div role="dialog" aria-modal="true" class="sheet ${kindCls} dialog-content fs-sheet" style="position:fixed;z-index:81">
			<header class="sh-h"><h2>Giữ suất flash sale</h2><button class="tap" aria-label="Đóng">${CLOSE}</button></header>
			<div class="sh-b">${body}</div><footer class="sh-f">${foot}</footer></div>`;
		document.body.insertAdjacentHTML("beforeend", html);
	}

	/** Hold page: the checkout page turned into "complete your flash order" (state: hold | expired). */
	function hold({ state = "hold", long = false } = {}) {
		const pageEl = document.querySelector(".checkout-page");
		if (state === "expired") {
			pageEl.innerHTML = `<div class="fstate"><span class="fstate-i">${INFO}</span><h1 class="h-disp">Hết thời gian giữ suất</h1>
			<p>Suất đã được trả lại cho đợt flash sale. Nếu đợt còn suất, bạn có thể giữ lại một lần nữa.</p>
			<div class="fstate-a"><a class="btn btn-buy" href="#">Quay lại flash sale</a><a class="btn btn-line" href="#">Xem sản phẩm</a></div></div>`;
			return;
		}
		const it = ITEMS[0];
		pageEl.querySelector(".steps")?.remove();
		document.querySelectorAll(".focus-back .lg").forEach((e) => (e.textContent = "Quay lại sản phẩm"));
		document.querySelectorAll(".focus-back .sm").forEach((e) => (e.textContent = "Sản phẩm"));
		pageEl.querySelector(".checkout-trust")?.remove();
		pageEl.querySelector(".page-h h1").textContent = "Hoàn tất đơn flash sale";
		pageEl.querySelector(".page-h").insertAdjacentHTML(
			"afterbegin",
			`<div class="fs-hold" role="timer"><span class="hfs-bolt" aria-hidden="true">${BOLT}</span><p><b>Suất của bạn được giữ đến 20:41</b>Điền địa chỉ và hoàn tất trước khi hết giờ. Quá giờ, suất được trả lại cho đợt.</p>${cells("09:41")}</div>`,
		);
		if (long) pageEl.querySelectorAll(".oi b").forEach((b) => (b.textContent = LONG));
		pageEl.querySelectorAll(".oi .checkout-price").forEach(
			(p) => (p.innerHTML = `<b class="money sale">${fmt(it.sale)}</b> <s class="was">${fmt(it.list)}</s>`),
		);
		pageEl.querySelectorAll(".oi .ltag").forEach((t) => (t.textContent = "Giá flash sale"));
		const sum = pageEl.querySelector(".sum");
		const lines = sum.querySelectorAll(".line-pair");
		lines[0].querySelector(".money").textContent = fmt(it.sale);
		lines[1].remove();
		lines[2].lastElementChild.outerHTML = `<span class="money">${fmt(30000)}</span>`;
		lines[3].querySelector(".money").textContent = fmt(it.sale + 30000);
		lines[3].firstElementChild.textContent = "Tổng";
		sum.querySelector(".checkout-saved").textContent = "Bạn tiết kiệm " + fmt(it.list - it.sale);
		pageEl.querySelectorAll(".summary-toggle > summary .money, .dock-total .money").forEach((m) => (m.textContent = fmt(it.sale + 30000)));
		pageEl.querySelectorAll(".dock-total small").forEach((s) => (s.textContent = "Tổng · 1 suất flash sale"));
		pageEl.querySelectorAll(".dock-save").forEach((s) => (s.textContent = "Tiết kiệm " + fmt(it.list - it.sale)));
		pageEl.querySelector(".checkout-freeship")?.remove();
		const dockBtn = pageEl.querySelector(".order-dock .btn-buy");
		if (dockBtn) dockBtn.textContent = "Hoàn tất đặt hàng";
		// Contact: phone fixed (the hold is tied to it).
		const mob = pageEl.querySelector("#recipientMobile")?.closest(".form-field");
		const tel = pageEl.querySelector("#recipientMobile");
		if (tel) {
			setVal(tel, "0912345678");
			tel.readOnly = true;
			tel.classList.add("fs-ro");
			mob.closest(".two").insertAdjacentHTML("afterend", '<p class="fs-ro-h">Đã dùng để giữ suất, không đổi được.</p>');
		}
		const nameInp = pageEl.querySelector("#recipientName");
		setVal(nameInp, "Nguyễn Thị Minh Anh");
		pageEl.querySelectorAll(".address-trigger span").forEach((s, i) => {
			s.textContent = i ? "Phường Bến Nghé" : "TP. Hồ Chí Minh";
			s.classList.remove("muted");
		});
		const addr = pageEl.querySelector("#recipientAddress");
		setVal(addr, "12 Nguyễn Trãi");
		const ship = pageEl.querySelector(".shipping-section");
		ship.querySelector(".shipping-prompt")?.remove();
		ship.insertAdjacentHTML(
			"beforeend",
			`<div class="shipopts"><label class="radio2 shipping-option on is-selected"><i></i><span><b>Giao Hàng Nhanh</b><small>Giao chuẩn</small></span><b>${fmt(30000)}</b></label>
			<label class="radio2 shipping-option"><i></i><span><b>Viettel Post</b><small>Giao chuẩn</small></span><b>${fmt(32000)}</b></label></div>
			<p class="msg delivery-estimate"><span>Dự kiến nhận hàng tại TP. Hồ Chí Minh: <strong>Thứ Hai 30/11 – Thứ Tư 2/12</strong></span></p>`,
		);
		ship.insertAdjacentHTML(
			"beforeend",
			'<p class="cod checkout-cod" style="margin:0">Thanh toán khi nhận hàng (COD) · được kiểm tra hàng trước khi trả tiền. Đơn flash sale không dùng kèm mã giảm giá.</p>',
		);
	}

	/** Fill a React-controlled input so the app keeps the value. */
	function setVal(el, v) {
		if (!el) return;
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);
		el.dispatchEvent(new Event("input", { bubbles: true }));
	}
	window.FM = { home, page, pdp, sheet, hold, ITEMS };
})();
