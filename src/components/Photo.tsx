"use client";
import NextImage, { type ImageProps } from "next/image";
import { useState } from "react";

// next/image with one fallback: a photo that fails to load (deleted in the CRM, CDN hiccup) shows the ELIMAZ
// placeholder in the same box instead of a broken-image icon. Used everywhere a product photo is shown.
// Photos fade in once loaded (lab "Thanh lịch tối giản": .shop img starts transparent, .in shows it); a photo the
// browser already has (cached, or loaded before the page woke up) shows at once. The first screen's main photos
// (priority) never wait for the fade and are fetched first: they are what the shopper looks at while the page loads.
const MISSING = "/media/photo-missing.svg";
export default function Photo(props: ImageProps) {
	const [broken, setBroken] = useState<ImageProps["src"] | null>(null);
	const [shown, setShown] = useState(!!props.priority);
	const failed = broken !== null && broken === props.src;
	return (
		<NextImage
			{...props}
			fetchPriority={props.priority ? "high" : props.fetchPriority}
			data-fade=""
			className={`${props.className ?? ""}${shown ? " in" : ""}`.trim()}
			src={failed ? MISSING : props.src}
			unoptimized={failed || props.unoptimized}
			ref={(img) => {
				if (img?.complete && img.naturalWidth) setShown(true);
			}}
			onLoad={(e) => {
				setShown(true);
				props.onLoad?.(e);
			}}
			onError={(e) => {
				setShown(true);
				if (!failed) setBroken(props.src);
				props.onError?.(e);
			}}
		/>
	);
}
