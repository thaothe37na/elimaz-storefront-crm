"use client";
import { createContext, type ReactNode, useContext } from "react";
import { support } from "../features/content/config";

/** Zalo link, its label and the support hours: the shop's settings from the CRM, else the built-in ones. */
export type Support = { zalo: string; label: string; hours: string };
const Context = createContext<Support>(support);
const BankQr = createContext(false);

export function SupportProvider({
	value,
	bankQr = false,
	children,
}: {
	value: Support;
	/** The shop takes bank transfers by QR now (CRM switch): the payment wording follows it. */
	bankQr?: boolean;
	children: ReactNode;
}) {
	return (
		<Context value={value}>
			<BankQr value={bankQr}>{children}</BankQr>
		</Context>
	);
}
export const useSupport = () => useContext(Context);
export const useBankQr = () => useContext(BankQr);
