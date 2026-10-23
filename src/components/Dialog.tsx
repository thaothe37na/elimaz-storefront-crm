"use client";
import * as Primitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode, RefObject } from "react";
export function Dialog({
	title,
	trigger,
	children,
	open,
	onOpenChange,
	returnFocusRef,
	variant = "standard",
	modal = true,
}: {
	title: string;
	trigger?: ReactNode;
	children: ReactNode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	returnFocusRef?: RefObject<HTMLElement | null>;
	variant?:
		| "standard"
		| "navigation"
		| "search"
		| "gallery"
		| "policy"
		| "menu";
	/** false: the rest of the page stays usable (the phone tab bar under the category menu). */
	modal?: boolean;
}) {
	return (
		<Primitive.Root open={open} onOpenChange={onOpenChange} modal={modal}>
			{trigger && <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>}
			<Primitive.Portal>
				{modal && <Primitive.Overlay className="dialog-overlay" />}
				<Primitive.Content
					className={`dialog-content dialog-${variant}`}
					aria-describedby={undefined}
					onCloseAutoFocus={(event) => {
						const element = returnFocusRef?.current;
						if (element?.isConnected) {
							event.preventDefault();
							element.focus();
						}
					}}
				>
					<div className="dialog-header">
						<Primitive.Title className="dialog-title">{title}</Primitive.Title>
						<Primitive.Close className="icon-button" aria-label="Đóng">
							<X aria-hidden="true" />
						</Primitive.Close>
					</div>
					{children}
				</Primitive.Content>
			</Primitive.Portal>
		</Primitive.Root>
	);
}
