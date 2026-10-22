import { Suspense } from "react";
import { Unsubscribe } from "../../components/Unsubscribe";
export const metadata = {
	title: "Hủy nhận tin",
	robots: { index: false, follow: false },
	referrer: "no-referrer" as const,
};
export default function Page() {
	return (
		<div className="shell-container">
			<Suspense>
				<Unsubscribe />
			</Suspense>
		</div>
	);
}
