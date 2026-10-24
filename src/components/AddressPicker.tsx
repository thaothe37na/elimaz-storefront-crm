"use client";
import {
	ArrowLeft,
	Check,
	ChevronDown,
	ChevronRight,
	Search,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { addressSchema } from "../features/checkout/contracts";
import { commerceRequest } from "../features/commerce/client";
import { Dialog } from "./Dialog";

type Location = { id: number; parentId: number | null; name: string };
function normalized(value: string) {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/đ/g, "d")
		.toLowerCase();
}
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
		const media = matchMedia("(min-width:1000px)");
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
		const timer = setTimeout(() => searchRef.current?.focus(), 0);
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
		normalized(row.name).includes(normalized(search)),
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
					className="text-link address-back"
					onClick={() => setStep("city")}
				>
					<ArrowLeft aria-hidden="true" />
					{cityName ?? "Chọn tỉnh/thành trước"}
				</button>
			)}
			{!loading && !error && (
				<div className="address-search">
					<Search aria-hidden="true" />
					<input
						ref={searchRef}
						type="search"
						aria-label={`Tìm ${kindLabel}`}
						placeholder={`Tìm ${kindLabel}`}
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						autoComplete="off"
					/>
				</div>
			)}
			{loading ? (
				<div className="inline-state" role="status" aria-busy="true">
					<span className="loading-mark" aria-hidden="true" />
					<h3>Đang tải địa chỉ</h3>
					<p>Thông tin người nhận vẫn được giữ.</p>
				</div>
			) : error ? (
				<div className="inline-state" role="alert">
					<h3>Chưa tải được địa chỉ</h3>
					<p>Kiểm tra kết nối rồi thử lại; không cần nhập lại người nhận.</p>
					<button
						type="button"
						className="button secondary"
						onClick={() => setRetry((x) => x + 1)}
					>
						Thử lại
					</button>
				</div>
			) : rows.length ? (
				<div
					role="listbox"
					aria-label={step === "city" ? "Tỉnh / thành phố" : "Phường / xã"}
					className="address-list"
				>
					{rows.map((row) => (
						<button
							type="button"
							role="option"
							aria-selected={row.id === selectedId}
							key={row.id}
							onClick={() => choose(row)}
						>
							<span>{row.name}</span>
							{row.id === selectedId ? (
								<Check aria-hidden="true" />
							) : (
								!desktop && <ChevronRight aria-hidden="true" />
							)}
						</button>
					))}
				</div>
			) : desktop ? (
				<p className="address-empty" role="status">
					Không tìm thấy địa chỉ phù hợp.
				</p>
			) : (
				<div className="inline-state" role="status">
					<h3>Chưa thấy địa chỉ cần tìm</h3>
					<p>
						Thử tên ngắn hơn hoặc đổi tỉnh/thành. Nếu vẫn chưa có, liên hệ
						ELIMAZ để được hỗ trợ.
					</p>
					<button
						type="button"
						className="text-link"
						onClick={() => {
							setSearch("");
							searchRef.current?.focus();
						}}
					>
						Xóa từ khóa
					</button>
				</div>
			)}
		</div>
	);
	return (
		<div className="checkout-pair address-picker" ref={root}>
			{(["city", "ward"] as const).map((kind) => (
				<div className="address-field" key={kind}>
					<span id={`${kind}-label`}>
						{kind === "city" ? "Tỉnh / Thành phố" : "Phường / Xã"}
					</span>
					<button
						type="button"
						className="address-trigger"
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
								<span data-empty={chosen ? undefined : ""}>
									{chosen ??
										(kind === "city" ? "Chọn tỉnh/thành" : "Chọn phường/xã")}
								</span>
							);
						})()}
						<ChevronDown size={16} aria-hidden="true" />
					</button>
					{desktop && step === kind && (
						<div className="address-popover">{options}</div>
					)}
				</div>
			))}
			{fieldError && (
				<p
					id="address-error"
					className="field-error address-error"
					role="alert"
				>
					{fieldError}
				</p>
			)}
			<Dialog
				open={!!step && !desktop}
				onOpenChange={(open) => {
					if (!open) setStep(null);
				}}
				returnFocusRef={focusReturn}
				title={step === "ward" ? "Chọn phường xã" : "Chọn tỉnh thành"}
			>
				{options}
			</Dialog>
		</div>
	);
}
