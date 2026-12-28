"use client";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { addressSchema } from "../features/checkout/contracts";
import { commerceRequest } from "../features/commerce/client";
import { stripAccents } from "../features/text";
import { Dialog } from "./Dialog";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";

type Location = { id: number; parentId: number | null; name: string };
/** Provinces and wards rarely change: one fetch per list per visit, so reopening the picker is instant. */
const addressCache = new Map<string, z.infer<typeof addressSchema>>();
/** Province name from the list already loaded by the picker (checkout's delivery estimate line). */
export const cityName = (id: number) =>
	addressCache.get("addresses")?.find((c) => c.id === id)?.name;
export function AddressPicker({
	cityId,
	wardId,
	onChange,
	fieldError,
}: {
	cityId: number;
	wardId: number;
	onChange: (cityId: number, wardId: number) => void;
	fieldError?: string;
}) {
	const [cities, setCities] = useState<Location[]>([]),
		[wards, setWards] = useState<Location[]>([]),
		[step, setStep] = useState<"city" | "ward" | null>(null),
		[search, setSearch] = useState(""),
		[desktop, setDesktop] = useState(false),
		[loading, setLoading] = useState(false),
		[error, setError] = useState(""),
		[retry, setRetry] = useState(0);
	const root = useRef<HTMLDivElement>(null),
		focusReturn = useRef<HTMLElement | null>(null),
		searchRef = useRef<HTMLInputElement>(null);
	useEffect(() => {
		const media = matchMedia("(min-width: 760px)");
		const change = () => setDesktop(media.matches);
		change();
		media.addEventListener("change", change);
		return () => media.removeEventListener("change", change);
	}, []);
	useEffect(() => {
		if (!step) return;
		const abort = new AbortController();
		setLoading(true);
		setError("");
		const path = step === "city" ? "addresses" : `addresses?parentId=${cityId}`;
		const cached = addressCache.get(path);
		if (cached) {
			if (step === "city") setCities(cached);
			else setWards(cached);
			setLoading(false);
			return;
		}
		commerceRequest(path, addressSchema)
			.then((rows) => {
				if (abort.signal.aborted) return;
				addressCache.set(path, rows);
				if (step === "city") setCities(rows);
				else setWards(rows);
				setLoading(false);
			})
			.catch(() => {
				if (!abort.signal.aborted) {
					setError("Chưa tải được địa chỉ. Vui lòng thử lại.");
					setLoading(false);
				}
			});
		return () => abort.abort();
	}, [step, cityId, retry]);
	useEffect(() => {
		setSearch("");
	}, [step]);
	// The province list is fetched as checkout opens (owner 05/11), so the first tap on "Tỉnh / thành phố" shows it
	// at once instead of waiting for the server.
	useEffect(() => {
		if (addressCache.has("addresses")) return;
		commerceRequest("addresses", addressSchema)
			.then((rows) => addressCache.set("addresses", rows))
			.catch(() => {
				/* The picker loads it again when opened. */
			});
	}, []);
	// A restored checkout draft arrives with ids only: load those lists (cached) so the fields show the names.
	useEffect(() => {
		if (!cityId) return;
		let live = true;
		const load = (
			path: string,
			set: (rows: z.infer<typeof addressSchema>) => void,
		) => {
			const cached = addressCache.get(path);
			if (cached) return set(cached);
			commerceRequest(path, addressSchema)
				.then((rows) => {
					addressCache.set(path, rows);
					if (live) set(rows);
				})
				.catch(() => {
					/* The picker loads it again when opened. */
				});
		};
		if (!cities.some((c) => c.id === cityId)) load("addresses", setCities);
		if (wardId && !wards.some((w) => w.id === wardId))
			load(`addresses?parentId=${cityId}`, setWards);
		return () => {
			live = false;
		};
	}, [cityId, wardId, cities, wards]);
	useEffect(() => {
		// Desktop dropdown: move focus into its search. Mobile sheet keeps focus on the
		// sheet so the keyboard does not cover the list until the customer taps search.
		if (!step || !desktop || loading) return;
		// 07/11 audit G3-01: on a 767px-high laptop the list opened under the fixed "Đặt hàng" bar, below the screen
		// edge; it is now scrolled into view (its scroll margin clears the bar) before its search takes the focus.
		const timer = setTimeout(() => {
			root.current
				?.querySelector(".address-popover")
				?.scrollIntoView({ block: "nearest" });
			searchRef.current?.focus({ preventScroll: true });
		}, 0);
		return () => clearTimeout(timer);
	}, [step, desktop, loading]);
	useEffect(() => {
		if (!desktop || !step) return;
		const outside = (e: PointerEvent) => {
			if (!root.current?.contains(e.target as Node)) setStep(null);
		};
		document.addEventListener("pointerdown", outside);
		return () => document.removeEventListener("pointerdown", outside);
	}, [desktop, step]);
	const close = () => {
		setStep(null);
		if (desktop) focusReturn.current?.focus();
	};
	const rows = (step === "city" ? cities : wards).filter((row) =>
		stripAccents(row.name).includes(stripAccents(search)),
	);
	const choose = (row: Location) => {
		if (step === "city") {
			onChange(row.id, 0);
			setWards([]);
			setStep("ward");
		} else {
			onChange(cityId, row.id);
			close();
		}
	};
	const kindLabel = step === "city" ? "tỉnh / thành phố" : "phường / xã";
	const selectedId = step === "city" ? cityId : wardId;
	const cityName = cities.find((r) => r.id === cityId)?.name;
	const options = (
		<div
			className={desktop ? "address-options" : "address-options address-sheet"}
			onKeyDown={(e) => {
				if (e.key === "Escape" && desktop) {
					e.preventDefault();
					close();
				}
				if (e.key === "ArrowDown" || e.key === "ArrowUp") {
					e.preventDefault();
					const buttons = [
						...e.currentTarget.querySelectorAll<HTMLButtonElement>(
							"[role=option]",
						),
					];
					const at = buttons.indexOf(
						document.activeElement as HTMLButtonElement,
					);
					buttons[
						(at + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
							buttons.length
					]?.focus();
				}
				if (e.key === "Home" || e.key === "End") {
					const buttons =
						e.currentTarget.querySelectorAll<HTMLButtonElement>(
							"[role=option]",
						);
					buttons[e.key === "Home" ? 0 : buttons.length - 1]?.focus();
				}
			}}
		>
			{step === "ward" && !desktop && (
				<button
					type="button"
					className="lnk address-back"
					onClick={() => setStep("city")}
				>
					<Icon name="back" />
					{cityName ?? "Chọn tỉnh/thành trước"}
				</button>
			)}
			{!loading && !error && (
				<label className="srch-field address-search">
					<Icon name="search" />
					<input
						ref={searchRef}
						type="search"
						aria-label={`Tìm ${kindLabel}`}
						placeholder={`Tìm ${kindLabel}`}
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						onKeyDown={(e) => {
							// Enter here would send the order form around the picker. The only match is chosen; several:
							// the first takes the focus, so a second Enter chooses it.
							if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
							e.preventDefault();
							if (rows.length === 1) choose(rows[0]);
							else
								document
									.querySelector<HTMLElement>(".address-options [role=option]")
									?.focus();
						}}
						autoComplete="off"
					/>
				</label>
			)}
			{loading ? (
				<StateBlock
					icon="clock"
					role="status"
					title="Đang tải địa chỉ"
					text="Thông tin người nhận vẫn được giữ."
				/>
			) : error ? (
				<StateBlock
					icon="info"
					role="alert"
					title="Chưa tải được địa chỉ"
					text="Kiểm tra kết nối rồi thử lại; không cần nhập lại người nhận."
				>
					<button
						type="button"
						className="btn btn-line"
						onClick={() => setRetry((x) => x + 1)}
					>
						Thử lại
					</button>
				</StateBlock>
			) : rows.length ? (
				<div
					role="listbox"
					aria-label={step === "city" ? "Tỉnh / thành phố" : "Phường / xã"}
					className="alist address-list"
				>
					{rows.map((row) => (
						<button
							type="button"
							role="option"
							aria-selected={row.id === selectedId}
							className={row.id === selectedId ? "on" : undefined}
							key={row.id}
							onClick={() => choose(row)}
						>
							<span>{row.name}</span>
							{row.id === selectedId && <Icon name="check" />}
						</button>
					))}
				</div>
			) : desktop ? (
				<p className="muted address-empty" role="status">
					Không tìm thấy địa chỉ phù hợp.
				</p>
			) : (
				<StateBlock
					icon="pin"
					role="status"
					title="Chưa thấy địa chỉ cần tìm"
					text="Thử tên ngắn hơn hoặc đổi tỉnh/thành. Nếu vẫn chưa có, liên hệ ELIMAZ để được hỗ trợ."
				>
					<button
						type="button"
						className="btn btn-line"
						onClick={() => {
							setSearch("");
							searchRef.current?.focus();
						}}
					>
						Xóa từ khóa
					</button>
				</StateBlock>
			)}
		</div>
	);
	return (
		<div className="two address-picker" ref={root}>
			{(["city", "ward"] as const).map((kind) => (
				<div
					className={
						"fld2 address-field" +
						(fieldError && (kind === "city" ? !cityId : !wardId) ? " bad" : "")
					}
					key={kind}
				>
					<span id={`${kind}-label`}>
						{kind === "city" ? "Tỉnh / Thành phố" : "Phường / Xã"}
					</span>
					<button
						type="button"
						className="trig address-trigger"
						aria-label={kind === "city" ? "Tỉnh / thành phố" : "Phường / xã"}
						aria-haspopup={desktop ? "listbox" : "dialog"}
						aria-expanded={step === kind}
						aria-invalid={
							fieldError && (kind === "city" ? !cityId : !wardId)
								? true
								: undefined
						}
						aria-describedby={fieldError ? "address-error" : undefined}
						disabled={kind === "ward" && !cityId}
						onClick={(e) => {
							focusReturn.current = e.currentTarget;
							setStep(step === kind ? null : kind);
						}}
					>
						{(() => {
							const chosen = (kind === "city" ? cities : wards).find(
								(r) => r.id === (kind === "city" ? cityId : wardId),
							)?.name;
							// A hint until chosen: sized and coloured like the text fields' placeholders.
							return (
								<span
									className={chosen ? undefined : "muted"}
									data-empty={chosen ? undefined : ""}
								>
									{chosen ??
										(kind === "city" ? "Chọn tỉnh/thành" : "Chọn phường/xã")}
								</span>
							);
						})()}
						<Icon name="down" />
					</button>
					{desktop && step === kind && (
						<div className="address-popover">{options}</div>
					)}
				</div>
			))}
			{fieldError && (
				<em
					id="address-error"
					className="ferr field-error address-error"
					role="alert"
				>
					{fieldError}
				</em>
			)}
			<Dialog
				open={!!step && !desktop}
				onOpenChange={(open) => {
					if (!open) setStep(null);
				}}
				returnFocusRef={focusReturn}
				variant="search"
				title={step === "ward" ? "Chọn phường xã" : "Chọn tỉnh thành"}
			>
				{options}
			</Dialog>
		</div>
	);
}
