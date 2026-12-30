import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AccountUnavailable } from "../../../components/AccountUnavailable";
import { AccountView } from "../../../components/AccountView";
import { getVerifiedCustomer } from "../../../server/auth/access";
import {
	customerAuthAvailable,
	getCustomerAuth,
} from "../../../server/auth/config";
import { accountOrders } from "../../../server/commerce/account-orders";
import { readCommerce } from "../../../server/commerce/read";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = {
	title: "Tài khoản ELIMAZ",
	referrer: "no-referrer" as const,
};
const views = [
	"dang-nhap",
	"dang-ky",
	"quen-mat-khau",
	"dat-lai-mat-khau",
	"xac-minh",
	"ho-so",
	"don-hang",
	"hoan-thien",
];
export default async function Page({
	params,
}: {
	params: Promise<{ path: string[] }>;
}) {
	const { path } = await params;
	if (path.length !== 1 || !views.includes(path[0])) notFound();
	if (!customerAuthAvailable()) return <AccountUnavailable />;
	const view = path[0],
		app = await getCustomerAuth();
	const protectedView = ["ho-so", "don-hang", "hoan-thien"].includes(view);
	const customer = protectedView
		? await getVerifiedCustomer(new Headers(await headers()))
		: null;
	if (protectedView && !customer)
		redirect(
			"/tai-khoan/dang-nhap?next=" + encodeURIComponent("/tai-khoan/" + view),
		);
	if (
		customer &&
		view === "hoan-thien" &&
		customer.contactPhone &&
		customer.acceptedTerms
	)
		redirect("/tai-khoan");
	if (
		customer &&
		view !== "hoan-thien" &&
		(!customer.contactPhone || !customer.acceptedTerms)
	)
		redirect("/tai-khoan/hoan-thien");
	return (
		<AccountView
			view={view}
			providers={app.providers}
			customer={
				customer
					? {
							id: customer.id,
							name: customer.name,
							email: customer.email,
							contactPhone: customer.contactPhone,
							acceptedTerms: customer.acceptedTerms,
						}
					: undefined
			}
			orders={
				customer && view === "don-hang"
					? (await accountOrders(readCommerce(), customer.id)).orders
					: []
			}
		/>
	);
}
