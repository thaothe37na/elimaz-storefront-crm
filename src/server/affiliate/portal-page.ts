// Shared start of every /tai-khoan/ctv page: the programme must be on, the shopper signed in with a finished account.
// SERVER ONLY. The account id given to the CRM is the verified customer's.
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getVerifiedCustomer } from "../auth/access";
import { customerAuthAvailable } from "../auth/config";
import { affiliateClient, affiliatePortal } from "../crm/affiliate";
import { affiliateSecret } from "./cookie";

export async function ctvContext(next: string) {
	if (!affiliateSecret()) notFound();
	if (!customerAuthAvailable()) notFound();
	const customer = await getVerifiedCustomer(new Headers(await headers()));
	if (!customer) redirect(`/tai-khoan/dang-nhap?next=${next}`);
	if (!customer.contactPhone || !customer.acceptedTerms)
		redirect("/tai-khoan/hoan-thien");
	const client = affiliateClient();
	return {
		customer,
		client,
		portal: client ? affiliatePortal(client, customer.id) : null,
		origin: process.env.APP_ORIGIN ?? "http://127.0.0.1:4175",
	};
}
