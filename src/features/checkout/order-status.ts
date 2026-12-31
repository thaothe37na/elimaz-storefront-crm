import type { PublicOrder } from "./contracts";

/** The short status label of an order, one set for the order page and the account's order list. */
const LABELS: Record<PublicOrder["status"], string> = {
	AwaitingConfirmation: "Chờ xác nhận",
	AwaitingPayment: "Chờ chuyển khoản",
	StockIssue: "Đang đối chiếu",
	ProcessingReview: "Đang đối chiếu",
	Preparing: "Đang chuẩn bị",
	AwaitingPickup: "Chờ thu gom",
	InTransit: "Đang giao",
	Delivered: "Đã giao",
	DeliveryIssue: "Cần hỗ trợ",
	ReturnInProgress: "Đang hoàn",
	ReturnReview: "Đã hoàn",
	Cancelled: "Đã hủy",
	ShipmentCancelled: "Đã hủy",
	Deleted: "Không còn hiệu lực",
};
const BAD: PublicOrder["status"][] = [
	"DeliveryIssue",
	"ReturnInProgress",
	"ReturnReview",
	"Cancelled",
	"ShipmentCancelled",
];
export const orderLabel = (status: PublicOrder["status"]) => LABELS[status];
export const orderTone = (status: PublicOrder["status"]): "ok" | "bad" | "" =>
	status === "Delivered" ? "ok" : BAD.includes(status) ? "bad" : "";
