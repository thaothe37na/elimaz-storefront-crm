"use client";
import { createContext, type ReactNode, useContext } from "react";
import { support } from "../features/content/config";

/** Zalo link, its label and the support hours: the shop's settings from the CRM, else the built-in ones. */
export type Support = { zalo: string; label: string; hours: string };
const Context = createContext<Support>(support);

export function SupportProvider({
	value,
	children,
}: {
	value: Support;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}
export const useSupport = () => useContext(Context);
