import type { InputHTMLAttributes } from "react";
export function FormField({
	label,
	hint,
	error,
	id,
	...props
}: InputHTMLAttributes<HTMLInputElement> & {
	label: string;
	hint?: string;
	error?: string;
	id: string;
}) {
	const described = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
	// Hint and error sit outside <label> so the accessible name stays exactly the label.
	return (
		<div className="form-field">
			<label htmlFor={id}>{label}</label>
			<input
				{...props}
				id={id}
				aria-invalid={error ? true : undefined}
				aria-describedby={described}
			/>
			{hint && !error && (
				<small id={`${id}-hint`} className="muted">
					{hint}
				</small>
			)}
			{error && (
				<span id={`${id}-error`} className="field-error" role="alert">
					{error}
				</span>
			)}
		</div>
	);
}
