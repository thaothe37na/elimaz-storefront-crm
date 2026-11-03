import type { InputHTMLAttributes } from "react";
/** Lab text field (fld2): label, outlined input, hint or error under it. */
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
		<div className={"fld2 form-field" + (error ? " bad" : "")}>
			<label htmlFor={id}>{label}</label>
			<input
				{...props}
				className={"inp " + (props.className ?? "")}
				id={id}
				aria-invalid={error ? true : undefined}
				aria-describedby={described}
			/>
			{hint && !error && <small id={`${id}-hint`}>{hint}</small>}
			{error && (
				<em id={`${id}-error`} className="ferr field-error" role="alert">
					{error}
				</em>
			)}
		</div>
	);
}
