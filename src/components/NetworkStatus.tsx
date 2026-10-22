"use client";
import { Wifi, WifiOff, X } from "lucide-react";
import { useEffect, useState } from "react";

// Design states Offline / OfflineRecovered (packet 10): selections are kept; nothing is resent automatically.
export function NetworkStatus() {
	const [state, setState] = useState<"online" | "offline" | "recovered">(
		"online",
	);
	useEffect(() => {
		if (!navigator.onLine) setState("offline");
		const off = () => setState("offline");
		const on = () => setState((s) => (s === "offline" ? "recovered" : s));
		window.addEventListener("offline", off);
		window.addEventListener("online", on);
		return () => {
			window.removeEventListener("offline", off);
			window.removeEventListener("online", on);
		};
	}, []);
	if (state === "online") return null;
	const offline = state === "offline";
	return (
		<div
			className="network-status"
			data-state={state}
			role="status"
			aria-live="polite"
		>
			{offline ? <WifiOff aria-hidden="true" /> : <Wifi aria-hidden="true" />}
			<div>
				<strong>
					{offline ? "Kết nối đang gián đoạn" : "Đã nối lại kết nối"}
				</strong>
				<p>
					{offline
						? "Giữ nguyên lựa chọn. Kiểm tra kết nối trước khi gửi lại cùng yêu cầu."
						: "Các lựa chọn vẫn được giữ. Kiểm tra lại thông tin trước khi gửi."}
				</p>
			</div>
			{!offline && (
				<button
					type="button"
					aria-label="Đóng thông báo"
					onClick={() => setState("online")}
				>
					<X aria-hidden="true" />
				</button>
			)}
		</div>
	);
}
