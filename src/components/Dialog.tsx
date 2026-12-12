"use client";
import * as Primitive from "@radix-ui/react-dialog";
import type { ReactNode, RefObject } from "react";
import { Icon } from "./lab/Icon";

/** Lab sheet kinds: a bottom sheet (dialog on laptops), the left drawer, a centred dialog, full-screen photos. */
const KIND = {
	standard: "sheet",
	navigation: "left",
	search: "tall",
	gallery: "zoom",
	policy: "sheet",
	menu: "left",
	dialog: "dialog",
} as const;
export function Dialog({
	title,
	trigger,
	children,
	footer,
	open,
	onOpenChange,
	returnFocusRef,
	variant = "standard",
	modal = true,
	className = "",
	style,
}: {
	title: string;
	trigger?: ReactNode;
	children: ReactNode;
	/** Sticky actions under the body (lab .sh-f). */
	footer?: ReactNode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	returnFocusRef?: RefObject<HTMLElement | null>;
	variant?: keyof typeof KIND;
	/** false: the rest of the page stays usable. */
	modal?: boolean;
	className?: string;
	/** Inline placement, e.g. a panel opened under the button that opened it. */
	style?: React.CSSProperties;
}) {
	return (
		<Primitive.Root open={open} onOpenChange={onOpenChange} modal={modal}>
			{trigger && <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>}
			<Primitive.Portal>
				{modal && <Primitive.Overlay className="scrim dialog-overlay" />}
				<Primitive.Content
					className={`sheet k-${KIND[variant]} dialog-content dialog-${variant} ${className}`}
					aria-describedby={undefined}
					style={style}
					onCloseAutoFocus={(event) => {
						const element = returnFocusRef?.current;
						if (element?.isConnected) {
							event.preventDefault();
							element.focus();
						}
					}}
				>
					<header className="sh-h">
						<Primitive.Title asChild>
							<h2>{title}</h2>
						</Primitive.Title>
						<Primitive.Close className="tap" aria-label="Đóng">
							<Icon name="x" />
						</Primitive.Close>
					</header>
					<div className="sh-b">{children}</div>
					{footer && <footer className="sh-f">{footer}</footer>}
				</Primitive.Content>
			</Primitive.Portal>
		</Primitive.Root>
	);
}
