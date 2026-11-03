"use client";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { type Opening, teams } from "../features/content/careers";
import { support } from "../features/content/config";

/** Open roles with a team filter; each row unfolds to duties, requirements and benefits. */
export function CareerOpenings({ openings }: { openings: Opening[] }) {
	const [team, setTeam] = useState("");
	if (!openings.length)
		return (
			<p className="career-empty">
				Hiện ELIMAZ chưa tuyển thêm vị trí nào. Bạn vẫn có thể gửi CV ở phần
				dưới để ELIMAZ liên hệ khi có vị trí phù hợp.
			</p>
		);
	const used = teams.filter((t) => openings.some((o) => o.team === t));
	const shown = openings.filter((o) => !team || o.team === team);
	return (
		<>
			<div className="career-teams" role="group" aria-label="Lọc theo nhóm">
				{["", ...used].map((t) => (
					<button
						key={t}
						type="button"
						aria-pressed={team === t}
						onClick={() => setTeam(t)}
					>
						{t || "Tất cả"}
					</button>
				))}
			</div>
			<div className="career-list">
				{shown.map((o, i) => (
					<details key={o.title} className="career-job" open={i === 0}>
						<summary>
							<span>
								<strong>{o.title}</strong>
								<small>
									{o.team} · {o.location} · {o.type}
								</small>
							</span>
							<span className="career-job-more">
								Xem <ArrowRight size={15} aria-hidden="true" />
							</span>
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
								className="btn btn-dark"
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
