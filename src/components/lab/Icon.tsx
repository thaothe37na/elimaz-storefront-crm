// Icons of the approved design lab "Thanh lịch tối giản · bản đầy đủ", drawn exactly as there (24px grid, stroke
// set by .ico in lab.css). Generated from the lab's ICON table; add new ones in the lab first.
const PATHS = {
	arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
	back: '<path d="M15 6l-6 6 6 6"/>',
	// Lightning (owner 04/11: the Flash sale tag).
	bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
	bag: '<path d="M6 7h12l1 14H5L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
	box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4V7Z"/><path d="m3 7 9 4 9-4M12 11v10"/>',
	camera:
		'<path d="M4 8h4l2-3h4l2 3h4v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
	cash: '<rect x="3" y="6" width="18" height="12" rx="1"/><circle cx="12" cy="12" r="3"/>',
	chat: '<path d="M4 5h16v11H9l-5 4V5Z"/>',
	check: '<path d="m5 12 5 5 9-10"/>',
	clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
	copy: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/>',
	down: '<path d="m6 9 6 6 6-6"/>',
	filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
	gift: '<rect x="3" y="8" width="18" height="5"/><path d="M5 13v8h14v-8M12 8v13M12 8S10 3 7.5 4.5 9 8 12 8Zm0 0s2-5 4.5-3.5S15 8 12 8Z"/>',
	grid: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
	heart:
		'<path d="M12 20s-7-4.4-9-9a4.6 4.6 0 0 1 8-4l1 1 1-1a4.6 4.6 0 0 1 8 4c-2 4.6-9 9-9 9Z"/>',
	home: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4v-9Z"/>',
	info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
	lock: '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
	mail: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="m3 7 9 6 9-6"/>',
	menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
	minus: '<path d="M5 12h14"/>',
	phone:
		'<path d="M6 3h4l2 5-3 2a11 11 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 4 5a2 2 0 0 1 2-2Z"/>',
	pin: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	quickbag:
		'<path d="M6 7h12l1 14H5L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0M12 11v6M9 14h6"/>',
	right: '<path d="m9 6 6 6-6 6"/>',
	search: '<path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.3-4.3"/>',
	shield: '<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6l-7-3Z"/>',
	spark:
		'<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
	star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.2 9.4l6.1-.8L12 3Z"/>',
	swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
	truck:
		'<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
	undo: '<path d="M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3"/>',
	user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
	x: '<path d="M6 6l12 12M18 6 6 18"/>',
	zoom: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4M11 8v6M8 11h6"/>',
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({
	name,
	className = "ico",
}: {
	name: IconName;
	className?: string;
}) {
	return (
		<svg
			className={className}
			viewBox="0 0 24 24"
			aria-hidden="true"
			// Fixed lab markup (no user input).
			dangerouslySetInnerHTML={{ __html: PATHS[name] }}
		/>
	);
}
