import { useState } from "react";
import { decimal } from "./workspace-api";

export type ChartDatum = {
	label: string;
	value: string;
	size: number;
	color?: string;
	note?: string;
};

export const CHART_PALETTE = [
	"#176b4a",
	"#c78524",
	"#3b6ea5",
	"#6c8578",
	"#b83b3b",
	"#2d8a68",
];

function pctText(part: number, total: number) {
	if (total <= 0) return "0%";
	const p = (part / total) * 100;
	return decimal(p.toFixed(p >= 10 || p === 0 ? 1 : 2)) + "%";
}

function compactCenter(raw: string): string {
	const trimmed = raw.trim();
	const rpMatch = /^([−-])?Rp\s*([\d.]+)(?:,\d+)?$/i.exec(trimmed);
	if (rpMatch) {
		const sign = rpMatch[1] ?? "";
		const num = Number(rpMatch[2].replace(/\./g, ""));
		if (Number.isFinite(num)) {
			if (num >= 1_000_000_000) {
				const v = (num / 1_000_000_000).toFixed(1).replace(".", ",").replace(/,0$/, "");
				return `${sign}Rp${v} M`;
			}
			if (num >= 1_000_000) {
				const v = (num / 1_000_000).toFixed(1).replace(".", ",").replace(/,0$/, "");
				return `${sign}Rp${v} jt`;
			}
			if (num >= 100_000) {
				const v = Math.round(num / 1_000);
				return `${sign}Rp${v} rb`;
			}
		}
	}
	const kgMatch = /^([\d.]+)(?:,(\d+))?\s*kg$/i.exec(trimmed);
	if (kgMatch) {
		const num = Number(kgMatch[1].replace(/\./g, "") + (kgMatch[2] ? "." + kgMatch[2] : ""));
		if (Number.isFinite(num) && num >= 10_000) {
			const v = (num / 1_000).toFixed(1).replace(".", ",").replace(/,0$/, "");
			return `${v} ton`;
		}
	}
	return trimmed;
}

function centerFontSize(text: string): number {
	if (text.length <= 8) return 15;
	if (text.length <= 11) return 13;
	return 11;
}

export function HorizontalBarChart({
	subtitle,
	items,
	max,
	showPercent = true,
}: {
	subtitle?: string;
	items: ChartDatum[];
	max?: number;
	showPercent?: boolean;
}) {
	const [active, setActive] = useState<number | null>(null);
	const clean = items.map((item) => ({ ...item, size: Math.max(0, item.size) }));
	const total = clean.reduce((s, x) => s + x.size, 0);
	const scaleMax = Math.max(
		max ?? 0,
		...clean.map((x) => x.size),
		1,
	);
	const denom = max && max > 0 ? max : total;
	const hovered = active !== null ? clean[active] : null;
	return (
		<div className="svg-chart svg-hbar">
			{subtitle && <p className="svg-chart-sub">{subtitle}</p>}
			{hovered && (
				<div className="svg-chart-tip" role="status">
					<strong>{hovered.label}</strong>: {hovered.value}
					{showPercent && denom > 0 && ` (${pctText(hovered.size, denom)})`}
					{hovered.note ? ` · ${hovered.note}` : ""}
				</div>
			)}
			<ul className="svg-hbar-list">
				{clean.map((item, i) => {
					const fill = item.color ?? CHART_PALETTE[i % CHART_PALETTE.length];
					const ratio = Math.min(1, item.size / scaleMax);
					const barWidth = Math.max(item.size > 0 ? 3 : 0, Math.round(ratio * 240));
					const isActive = active === i;
					return (
						<li
							key={item.label}
							className={isActive ? "is-active" : undefined}
							onMouseEnter={() => setActive(i)}
							onMouseLeave={() => setActive(null)}
						>
							<div className="svg-hbar-head">
								<span className="svg-hbar-label">
									<i style={{ background: fill }} aria-hidden="true" />
									{item.label}
								</span>
								<span className="svg-hbar-val">
									<strong>{item.value}</strong>
									{showPercent && denom > 0 && (
										<small>{pctText(item.size, denom)}</small>
									)}
								</span>
							</div>
							<svg
								className="svg-hbar-svg"
								viewBox="0 0 240 14"
								preserveAspectRatio="none"
								role="img"
								aria-label={`${item.label}: ${item.value}${showPercent && denom > 0 ? ` (${pctText(item.size, denom)})` : ""}`}
							>
								<title>
									{item.label}: {item.value}
									{showPercent && denom > 0 ? ` (${pctText(item.size, denom)})` : ""}
									{item.note ? ` · ${item.note}` : ""}
								</title>
								<rect x="0" y="2" width="240" height="10" rx="5" fill="#e9efec" />
								<line x1="60" y1="2" x2="60" y2="12" stroke="#ffffff" strokeWidth="1" />
								<line x1="120" y1="2" x2="120" y2="12" stroke="#ffffff" strokeWidth="1" />
								<line x1="180" y1="2" x2="180" y2="12" stroke="#ffffff" strokeWidth="1" />
								{barWidth > 0 && (
									<rect
										x="0"
										y="2"
										width={barWidth}
										height="10"
										rx="5"
										fill={fill}
										opacity={active === null || isActive ? 1 : 0.45}
									/>
								)}
							</svg>
							{item.note && <small className="svg-hbar-note">{item.note}</small>}
						</li>
					);
				})}
			</ul>
		</div>
	);
}

export function DonutChart({
	subtitle,
	centerLabel,
	centerValue,
	segments,
}: {
	subtitle?: string;
	centerLabel?: string;
	centerValue?: string;
	segments: ChartDatum[];
}) {
	const [active, setActive] = useState<number | null>(null);
	const clean = segments.map((s, i) => ({
		...s,
		size: Math.max(0, s.size),
		color: s.color ?? CHART_PALETTE[i % CHART_PALETTE.length],
	}));
	const total = clean.reduce((sum, s) => sum + s.size, 0);
	const r = 72;
	const c = 2 * Math.PI * r;
	let offset = 0;
	const hovered = active !== null ? clean[active] : null;
	const rawCenter = hovered
		? pctText(hovered.size, total)
		: (centerValue ?? (total > 0 ? "100%" : "0"));
	const displayCenter = compactCenter(rawCenter);
	const displayLabel = hovered
		? hovered.label.length > 16
			? hovered.label.slice(0, 15) + "…"
			: hovered.label
		: (centerLabel ?? "Total");

	return (
		<div className="svg-chart svg-donut">
			{subtitle && <p className="svg-chart-sub">{subtitle}</p>}
			{hovered && (
				<div className="svg-chart-tip" role="status">
					<strong>{hovered.label}</strong>: {hovered.value} ({pctText(hovered.size, total)})
				</div>
			)}
			<div className="svg-donut-wrap">
				<svg
					className="svg-donut-svg"
					viewBox="0 0 180 180"
					role="img"
					aria-label={`${subtitle ?? centerLabel ?? "Grafik komposisi"}: ${rawCenter}`}
				>
					<title>
						{centerLabel ?? "Total"}: {centerValue ?? rawCenter}
					</title>
					<circle
						cx="90"
						cy="90"
						r={r}
						fill="none"
						stroke="#e9efec"
						strokeWidth="15"
					/>
					{total > 0 &&
						clean.map((s, i) => {
							if (s.size <= 0) return null;
							const frac = s.size / total;
							const nonZeroCount = clean.filter((x) => x.size > 0).length;
							const dash = Math.max(2, frac * c - (nonZeroCount > 1 ? 2.5 : 0));
							const currentOffset = offset;
							offset += frac * c;
							const isActive = active === i;
							return (
								<circle
									key={s.label}
									cx="90"
									cy="90"
									r={r}
									fill="none"
									stroke={s.color}
									strokeWidth={isActive ? 18 : 15}
									strokeDasharray={`${dash} ${c}`}
									strokeDashoffset={-currentOffset}
									transform="rotate(-90 90 90)"
									opacity={active === null || isActive ? 1 : 0.45}
									onMouseEnter={() => setActive(i)}
									onMouseLeave={() => setActive(null)}
									style={{ cursor: "pointer" }}
								>
									<title>
										{s.label}: {s.value} ({pctText(s.size, total)})
									</title>
								</circle>
							);
						})}
					<text
						x="90"
						y="86"
						textAnchor="middle"
						className="svg-donut-val"
						fontSize={centerFontSize(displayCenter)}
					>
						{displayCenter}
					</text>
					<text x="90" y="104" textAnchor="middle" className="svg-donut-lbl">
						{displayLabel}
					</text>
				</svg>
				<ul className="svg-donut-legend">
					{clean.map((s, i) => (
						<li
							key={s.label}
							className={active === i ? "is-active" : undefined}
							onMouseEnter={() => setActive(i)}
							onMouseLeave={() => setActive(null)}
						>
							<span className="svg-legend-left">
								<i style={{ background: s.color }} aria-hidden="true" />
								<span className="svg-legend-name">{s.label}</span>
							</span>
							<span className="svg-legend-val">
								<strong>{s.value}</strong>
								<small>{pctText(s.size, total)}</small>
							</span>
						</li>
					))}
				</ul>
			</div>
		</div>
	);
}

export function TrendBarChart({
	subtitle,
	items,
	max,
}: {
	subtitle?: string;
	items: ChartDatum[];
	max?: number;
}) {
	const [active, setActive] = useState<number | null>(null);
	const clean = items.map((s, i) => ({
		...s,
		size: Math.max(0, s.size),
		color: s.color ?? CHART_PALETTE[0],
		idx: i,
	}));
	const scaleMax = Math.max(max ?? 0, ...clean.map((x) => x.size), 1);
	const width = 320;
	const height = 148;
	const padTop = 18;
	const padBottom = 34;
	const padX = 14;
	const plotH = height - padTop - padBottom;
	const plotW = width - padX * 2;
	const step = clean.length ? plotW / clean.length : plotW;
	const barW = Math.min(38, Math.max(16, step * 0.54));
	const hovered = active !== null ? clean[active] : null;

	return (
		<div className="svg-chart svg-trend">
			{subtitle && <p className="svg-chart-sub">{subtitle}</p>}
			{hovered && (
				<div className="svg-chart-tip" role="status">
					<strong>{hovered.label}</strong>: {hovered.value}
					{hovered.note ? ` · ${hovered.note}` : ""}
				</div>
			)}
			<svg
				className="svg-trend-svg"
				viewBox={`0 0 ${width} ${height}`}
				role="img"
				aria-label={subtitle ?? "Grafik tren batang"}
			>
				{[0, 0.5, 1].map((tick) => {
					const y = padTop + plotH * (1 - tick);
					return (
						<line
							key={tick}
							x1={padX}
							y1={y}
							x2={width - padX}
							y2={y}
							stroke={tick === 0 ? "#c5d1cb" : "#e6ece8"}
							strokeDasharray={tick === 0 ? undefined : "3 3"}
							strokeWidth="1"
						/>
					);
				})}
				{clean.map((item, i) => {
					const ratio = Math.min(1, item.size / scaleMax);
					const h = Math.max(item.size > 0 ? 4 : 0, Math.round(ratio * plotH));
					const cx = padX + step * i + step / 2;
					const x = cx - barW / 2;
					const y = padTop + plotH - h;
					const isActive = active === i;
					const shortLabel =
						item.label.length > 12 ? item.label.slice(0, 11) + "…" : item.label;
					return (
						<g
							key={item.label + i}
							onMouseEnter={() => setActive(i)}
							onMouseLeave={() => setActive(null)}
							style={{ cursor: "pointer" }}
						>
							<title>
								{item.label}: {item.value}
								{item.note ? ` · ${item.note}` : ""}
							</title>
							<rect
								x={x}
								y={y}
								width={barW}
								height={h}
								rx="4"
								fill={item.color}
								opacity={active === null || isActive ? 1 : 0.45}
							/>
							<text
								x={cx}
								y={Math.max(12, y - 5)}
								textAnchor="middle"
								className="svg-trend-top"
							>
								{item.note ?? item.value}
							</text>
							<text
								x={cx}
								y={height - 12}
								textAnchor="middle"
								className="svg-trend-lbl"
							>
								{shortLabel}
							</text>
						</g>
					);
				})}
			</svg>
		</div>
	);
}
