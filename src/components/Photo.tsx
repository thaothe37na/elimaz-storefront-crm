"use client";
import NextImage, { type ImageProps } from "next/image";
import { useState } from "react";

// next/image with one fallback: a photo that fails to load (deleted in Nhanh, CDN hiccup) shows the ELIMAZ
// placeholder in the same box instead of a broken-image icon. Used everywhere a product photo is shown.
const MISSING = "/media/photo-missing.svg";
export default function Photo(props: ImageProps) {
	const [broken, setBroken] = useState<ImageProps["src"] | null>(null);
	const failed = broken !== null && broken === props.src;
	return (
		<NextImage
			{...props}
			src={failed ? MISSING : props.src}
			unoptimized={failed || props.unoptimized}
			onError={(e) => {
				if (!failed) setBroken(props.src);
				props.onError?.(e);
			}}
		/>
	);
}
