"use client";
import { useState } from "react";
import { type Opening, teams } from "../features/content/careers";
import { Icon } from "./lab/Icon";
import { useSupport } from "./SupportContext";

/** Open roles with a team filter (lab chips); each role unfolds (lab .acc) to duties, requirements and benefits. */
export function CareerOpenings({ openings }: { openings: Opening[] }) {
	const support = useSupport();
	const [team, setTeam] = useState("");
	if (!openings.length)
		return (
			<p className="muted career-empty">
				Hiện ELIMAZ chưa tuyển thêm vị trí nào. Bạn vẫn có thể gửi CV ở phần
				dưới để ELIMAZ liên hệ khi có vị trí phù hợp.
			</p>
		);
	const used = teams.filter((t) => openings.some((o) => o.team === t));
	const shown = openings.filter((o) => !team || o.team === team);
	return (
		<>
			<div
				className="chips career-teams"
				role="group"
				aria-label="Lọc theo nhóm"
			>
				{["", ...used].map((t) => (
					<button
						key={t}
						type="button"
						className="chip"
						aria-pressed={team === t}
						onClick={() => setTeam(t)}
					>
						{t || "Tất cả"}
					</button>
				))}
			</div>
			<div className="career-list">
				{shown.map((o, i) => (
					<details key={o.title} className="acc career-job" open={i === 0}>
						<summary>
							<span>
								<strong>{o.title}</strong>
								<small>
									{o.team} · {o.location} · {o.type}
								</small>
							</span>
							<Icon name="down" />
						</summary>
						<div className="career-job-body">
							{(
								[
									["Công việc", o.duties],
									["Yêu cầu", o.requirements],
									["Quyền lợi", o.benefits],
								] as const
							).map(([title, lines]) => (
								<div key={title}>
									<h3>{title}</h3>
									<ul>
										{lines.map((line) => (
											<li key={line}>{line}</li>
										))}
									</ul>
								</div>
							))}
							<a
								className="btn btn-line sm"
								href={support.zalo}
								target="_blank"
								rel="noopener noreferrer"
							>
								Ứng tuyển qua Zalo
							</a>
						</div>
					</details>
				))}
			</div>
		</>
	);
}
