import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AccountUnavailable } from "../../components/AccountUnavailable";
import { AccountView } from "../../components/AccountView";
import { getVerifiedCustomer } from "../../server/auth/access";
import { affiliateSecret } from "../../server/affiliate/cookie";
import { customerAuthAvailable } from "../../server/auth/config";
import { accountOrders } from "../../server/commerce/account-orders";
import { readCommerce } from "../../server/commerce/read";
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
	const { orders, count } = await accountOrders(readCommerce(), customer.id, 1);
	return (
		<AccountView
			orders={orders}
			orderCount={count}
			view="tong-quan"
			affiliate={affiliateSecret() !== null}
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
