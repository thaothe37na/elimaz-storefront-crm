"use client";
import { useCallback, useState } from "react";
import { paymentLinkSchema } from "../features/checkout/contracts";
import { commerceRequest } from "../features/commerce/client";
import { StateBlock } from "./lab/StateBlock";
import { useSupport } from "./SupportContext";
import { TransferPanel } from "./TransferPanel";

/** /thanh-toan/{token}: the transfer behind a link staff sent. The token goes in the request body, not an address. */
export function PaymentLink({ token }: { token: string }) {
	const support = useSupport();
	const [code, setCode] = useState("");
	const load = useCallback(async () => {
		const data = await commerceRequest("payment-links", paymentLinkSchema, {
			body: { token },
		});
		setCode(data.orderCode);
		return data;
	}, [token]);
	return (
		<div className="narrow2 pay-page">
			{code && <span className="eyebrow">Đơn {code}</span>}
			<TransferPanel
				level={1}
				load={load}
				paidText="ELIMAZ đã nhận tiền cho đơn của bạn. Cảm ơn bạn."
				missing={
					<StateBlock
						icon="info"
						level={1}
						title="Link thanh toán không còn dùng được"
						text="Link có thể đã được thay bằng link mới hoặc đã hủy. Vui lòng nhắn ELIMAZ để nhận link đúng."
					>
						<a
							className="btn btn-dark"
							href={support.zalo}
							target="_blank"
							rel="noopener noreferrer"
						>
							Nhắn Zalo ELIMAZ
						</a>
					</StateBlock>
				}
			/>
		</div>
	);
}
