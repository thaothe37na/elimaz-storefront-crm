export function safeReturnPath(value: string | null | undefined) {
	if (
		!value ||
		!value.startsWith("/") ||
		value.startsWith("//") ||
		value.includes("\\") ||
		/[\u0000-\u001f\u007f]/.test(value) ||
		value.length > 500
	)
		return "/tai-khoan";
	return value;
}
