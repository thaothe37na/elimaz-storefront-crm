import { FeedbackForm } from "../../components/FeedbackForm";
import { feedbackTopic } from "../../features/feedback/topics";
export const metadata = {
	title: "Góp ý cho ELIMAZ",
	description: "Gửi góp ý về sản phẩm, giao hàng hay trang web cho ELIMAZ.",
	alternates: { canonical: "/gop-y" },
};
/**
 * Links from the shopping flow open the form ready to type (owner 05/11): ?chu-de=<topic> picks the topic and ?don=
 * fills the order code. Anything else in the link is ignored.
 */
export default async function Page({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const params = await searchParams;
	const one = (v: string | string[] | undefined) =>
		typeof v === "string" ? v : undefined;
	const order = one(params.don)?.trim();
	return (
		<FeedbackForm
			topic={feedbackTopic(one(params["chu-de"]))}
			orderRef={
				order && /^[A-Za-z0-9._-]{1,64}$/.test(order) ? order : undefined
			}
		/>
	);
}
