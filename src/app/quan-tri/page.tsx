import type { Metadata } from "next";
import { AdminConsole } from "../../components/admin/AdminConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
	title: "Quản trị website",
	robots: { index: false, follow: false },
	referrer: "no-referrer",
};
export default function Page() {
	return <AdminConsole />;
}
