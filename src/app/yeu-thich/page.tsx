import { WishlistPage } from "../../components/WishlistPage";
export const metadata = {
	title: "Yêu thích",
	robots: { index: false, follow: false },
};
export default function Page() {
	return (
		<div className="shell-container">
			<WishlistPage />
		</div>
	);
}
