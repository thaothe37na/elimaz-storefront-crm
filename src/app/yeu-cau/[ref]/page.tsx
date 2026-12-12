import { SupportCase } from "../../../components/SupportCase";
export const metadata = {
	title: "Hồ sơ hỗ trợ",
	robots: { index: false, follow: false },
	referrer: "no-referrer" as const,
};
export default async function Page({
	params,
}: {
	params: Promise<{ ref: string }>;
}) {
	return <SupportCase requestRef={(await params).ref} />;
}
