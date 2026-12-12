import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AccountUnavailable } from "../../components/AccountUnavailable";
import { AccountView } from "../../components/AccountView";
import { getVerifiedCustomer } from "../../server/auth/access";
import { customerAuthAvailable } from "../../server/auth/config";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = {
	title: "Tài khoản",
	referrer: "no-referrer" as const,
};
export default async function Page() {
	if (!customerAuthAvailable()) return <AccountUnavailable />;
	const customer = await getVerifiedCustomer(new Headers(await headers()));
	if (!customer) redirect("/tai-khoan/dang-nhap?next=/tai-khoan");
	if (!customer.contactPhone || !customer.acceptedTerms)
		redirect("/tai-khoan/hoan-thien");
	return (
		<AccountView
			view="tong-quan"
			customer={{
				id: customer.id,
				name: customer.name,
				email: customer.email,
				contactPhone: customer.contactPhone,
				acceptedTerms: customer.acceptedTerms,
			}}
		/>
	);
}
