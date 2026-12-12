import { WishlistPage } from "../../components/WishlistPage";
export const metadata = {
	title: "Yêu thích",
	robots: { index: false, follow: false },
};
export default function Page() {
	// Full page width like the lab's wishlist (the list grid sets its own frame and gutters).
	return <WishlistPage />;
}
