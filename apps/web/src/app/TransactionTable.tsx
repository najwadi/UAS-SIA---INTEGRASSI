import { Breakdown, RecordPanel, Ratio } from "./RecordTools";
import { matchesNumber, useReference } from "./References";
import { Icon } from "./PortalShell";
import { useId, useState, useEffect, useRef, type ReactNode } from "react";
import { useListValue } from "./list-state";
import { decimal, money, type CellRow } from "./workspace-api";

type Column = [string, string];
const plain = (row: CellRow, key: string) => String(row[key] ?? "—");
// Fields without units in the visible heading still use their ledger unit.
const currencyKeys = new Set([
	"base_pay",
	"OT_pay",
	"allowance",
	"unpaid",
	"gross",
	"withholding",
	"take_home",
	"corrected_gross",
	"corrected_withholding",
	"corrected_net",
	"employee_receivable",
	"salary_balance",
	"outstanding_amount",
	"committed",
	"realized",
	"available",
	"order_price",
	"price",
]);
const measureKeys = new Set([
	"qty",
	"quantity",
	"accepted",
	"held",
	"rejected",
	"remaining",
	"unbilled",
	"unresolved",
	"billed",
	"returned_unbilled",
	"used_qty",
	"held_qty",
	"reserved",
	"pending_delivery",
	"disputed",
	"controlled",
	"cancelled",
	"hours",
	"overtime",
]);
function numberFormat(key: string, label: string) {
	if (/\(Rp(?:\/kg)?\)/.test(label)) return money;
	if (/\((kg|%|jam)\)/.test(label)) return decimal;
	if (currencyKeys.has(key)) return money;
	if (measureKeys.has(key)) return decimal;
}
function numeric(key: string, label: string) {
	if (numberFormat(key, label)) return true;
	return /\((?:Rp|Rp\/kg|kg|%|hari|jam)\)|^(Kuantitas|Jumlah|Bruto|Tara|Netto|Debit|Kredit|Sisa|Potongan|Lembur|Tunjangan|Cuti tanpa upah|Bersih|Piutang|Jam|Harga|Nilai|Saldo|Alokasi terkini)\b/i.test(
		label,
	);
}
const collator = new Intl.Collator("id-ID", {
	numeric: true,
	sensitivity: "base",
});
function compareValues(a: string, b: string) {
	// Compare SQL decimal values without rounding through IEEE-754.
	if ([a, b].every((x) => /^-?\d+(\.\d+)?$/.test(x))) {
		const places = Math.max(...[a, b].map((x) => x.split(".")[1]?.length ?? 0));
		const scaled = (x: string) => {
			const [whole, fraction = ""] = x.split(".");
			return BigInt(whole + fraction.padEnd(places, "0"));
		};
		const x = scaled(a),
			y = scaled(b);
		return x === y ? 0 : x < y ? -1 : 1;
	}
	return collator.compare(a, b);
}
function ScrollableTable({
	title,
	stackOnPhone,
	children,
}: {
	title: string;
	stackOnPhone: boolean;
	children: ReactNode;
}) {
	const ref = useRef<HTMLElement>(null);
	const hint = useId();
	const [mode, setMode] = useState<boolean>();
	const [mobile, setMobile] = useState(
		() => matchMedia("(max-width:40rem)").matches,
	);
	useEffect(() => {
		const query = matchMedia("(max-width:40rem)");
		function resize() {
			setMobile(query.matches);
			setMode(undefined);
		}
		query.addEventListener("change", resize);
		return () => query.removeEventListener("change", resize);
	}, []);
	const stacked = mode ?? (stackOnPhone && mobile);
	const [overflow, setOverflow] = useState(false);
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const measure = () => setOverflow(el.scrollWidth > el.clientWidth + 1);
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		if (el.firstElementChild) observer.observe(el.firstElementChild);
		measure();
		return () => observer.disconnect();
	}, []);
	return (
		<>
			{(overflow || stacked || (stackOnPhone && mobile)) && (
				<div className="table-mode">
					<p className="scroll-tip" id={hint}>
						{stacked
							? "Tampilan per baris"
							: "Geser atau gunakan tombol panah untuk kolom lain."}
					</p>
					<button
						type="button"
						aria-label={(stacked ? "Lihat tabel " : "Per baris ") + title}
						data-active={stacked}
						onClick={() => setMode(!stacked)}
					>
						{stacked ? "Lihat tabel" : "Per baris"}
					</button>
				</div>
			)}
			<section
				ref={ref}
				className="scroll table-viewport"
				data-stacked={stacked}
				aria-label={overflow ? `Kolom ${title}` : undefined}
				aria-describedby={overflow ? hint : undefined}
				tabIndex={overflow ? 0 : undefined}
			>
				{children}
			</section>
		</>
	);
}
export function focusReturnList(el: HTMLDivElement | null) {
	if (el && location.hash === "#" + el.id) el.focus();
}
export function TransactionTable({
	title,
	rows,
	columns,
	display: describe = plain,
	serverPage,
	cell,
	links,
}: {
	title: string;
	rows: CellRow[];
	columns: Column[];
	serverPage?: number;
	display?: (row: CellRow, key: string) => string;
	cell?: (row: CellRow, key: string, value: string) => ReactNode;
	links?: (row: CellRow) => [string, string][];
}) {
	// A server-paginated report must expose the entire page, with a single pager.
	const pageSize = serverPage ? Math.max(1, rows.length) : 25;
	const queryKey = serverPage ? title + ".server." + serverPage : title;
	const reference = useReference();
	const formats = new Map(
		columns.map(([k, label]) => [k, numberFormat(k, label)] as const),
	);
	function display(row: CellRow, k: string) {
		const value = describe(row, k);
		const format = formats.get(k);
		return format && value === String(row[k]) ? format(value) : value;
	}
	const [query, setQuery] = useListValue<string>(queryKey + ".query", "");
	const [page, setPage] = useListValue<number>(title + ".page", 0);
	const id = useId();
	const searchable =
		rows.length >= 4 ||
		rows.length > 7 ||
		query.length > 0 ||
		(rows.length > 1 &&
			rows.some((row) =>
				columns.some(([k]) =>
					/^(?:DEMO-2612-|LAT-2612-|M4-[DQ]-)/.test(String(row[k])),
				),
			));
	const needle = searchable ? query.trim().toLocaleLowerCase("id-ID") : "";
	const [order, setOrder] = useListValue<string>(title + ".order", "");
	const [by, direction] = order.split(":");
	const [picked, setPicked] = useState<CellRow | null>(null);
	const [narrow, setNarrow] = useState(
		() => typeof matchMedia !== "undefined" && matchMedia("(max-width: 56rem)").matches,
	);
	useEffect(() => {
		if (typeof matchMedia === "undefined") return;
		const query = matchMedia("(max-width: 56rem)");
		const sync = () => setNarrow(query.matches);
		query.addEventListener("change", sync);
		return () => query.removeEventListener("change", sync);
	}, []);
	const hasLinks = Boolean(links && rows.some((r) => links(r).length > 0));
	const showInspect = narrow;
	const showActionCol = showInspect || hasLinks;
	const [selectedGroup, setGroup] = useListValue<string>(
		queryKey + ".group",
		"",
	);
	const groupKey = [
		"state",
		"status",
		"decision",
		"grade",
		"kind",
		"type",
		"role",
		"product",
		"item",
		"customer",
		"source",
	].find(
		(k) =>
			columns.some(([key]) => key === k) &&
			new Set(rows.map((r) => r[k])).size > 1,
	);
	const groupOf = (r: CellRow) =>
		groupKey ? String(display(r, groupKey) || "Lainnya") : "";
	const groups = rows.map(groupOf);
	const active =
		new Set(groups).size <= 10 && groups.includes(selectedGroup)
			? selectedGroup
			: "";
	const source = active ? rows.filter((r) => groupOf(r) === active) : rows;
	const filtered = needle
		? source.filter((row) =>
				columns.some(
					([key]) =>
						matchesNumber(display(row, key), needle) ||
						matchesNumber(String(row[key] ?? ""), needle),
				),
			)
		: source;
	const matches = columns.some(([key]) => key === by)
		? [...filtered].sort((a, b) => {
				const raw = (row: CellRow) =>
					/^-?\d+(\.\d+)?$/.test(String(row[by]))
						? String(row[by])
						: display(row, by);
				return (
					compareValues(raw(a), raw(b)) * (direction === "descending" ? -1 : 1)
				);
			})
		: filtered;
	const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
	const current = serverPage ? 0 : Math.min(page, lastPage);
	const start = current * pageSize;
	function search(value: string) {
		setQuery(value);
		setPage(0);
	}
	if (!rows.length)
		return (
			<p className="table-empty">
				<Icon name="documents" /> Belum ada catatan untuk {title}.
			</p>
		);
	return (
		<div className="transaction-table">
			{groupKey && (
				<Breakdown
					items={groups}
					value={active}
					label={columns.find(([k]) => k === groupKey)?.[1]}
					select={(v) => {
						setGroup(v);
						setPage(0);
					}}
				/>
			)}
			{picked && rows.includes(picked) && (
				<RecordPanel
					title={title}
					close={() => setPicked(null)}
					rows={columns.map(([k, l]) => [l, reference(display(picked, k))])}
				>
					{links?.(picked).map(([href, label]) => (
						<p key={href}>
							<a href={href}>{label}</a>
						</p>
					))}
				</RecordPanel>
			)}
			{searchable && (
				<div className="table-tools">
					<label htmlFor={id}>Cari di tabel</label>
					<input
						id={id}
						type="search"
						aria-label={`Cari di tabel ${title}`}
						value={query}
						onChange={(e) => search(e.target.value)}
						placeholder="Nama, nilai, atau kode asli"
					/>
					<span aria-live="polite" aria-atomic="true">
						{matches.length
							? `${start + 1}–${Math.min(start + pageSize, matches.length)} dari ${matches.length} baris`
							: "0 hasil"}
					</span>
				</div>
			)}
			{matches.length ? (
				<ScrollableTable
					title={title}
					stackOnPhone={
						[
							"Saldo per lot",
							"Jurnal per dokumen",
							"Neraca saldo kumulatif",
							"Hasil dan sisa karantina",
						].includes(title) ||
						columns.some(([key]) =>
							[
								"free",
								"corrected_net",
								"outstanding",
								"effective_amount",
								"credit_limit",
								"book_balance",
								"average",
							].includes(key),
						)
					}
				>
					<table
						aria-label={title}
						className={
							columns[0]?.[0] === "name" && columns.length > 5
								? "name-index"
								: undefined
						}
					>
						<thead>
							<tr>
								{columns.map(([key, label]) => (
									<th
										key={key}
										scope="col"
										aria-sort={
											by === key
												? direction === "descending"
													? "descending"
													: "ascending"
												: undefined
										}
										className={numeric(key, label) ? "amount-cell" : undefined}
									>
										<span className="compact-label">{label}</span>
										{rows.length > 1 ? (
											<button
												className="sort-control"
												type="button"
												title={
													by !== key
														? "Urutkan naik"
														: direction === "ascending"
															? "Urutkan turun"
															: "Kembali ke urutan awal"
												}
												onClick={() => {
													setOrder(
														by !== key
															? key + ":ascending"
															: direction === "ascending"
																? key + ":descending"
																: "",
													);
													setPage(0);
												}}
											>
												{label}
												<Icon name={by === key ? direction : "sort"} />
											</button>
										) : (
											<span className="wide-label">{label}</span>
										)}
									</th>
								))}
								{showActionCol && (
									<th scope="col">{showInspect ? "Detail" : "Tautan"}</th>
								)}
							</tr>
						</thead>
						<tbody>
							{matches.slice(start, start + pageSize).map((row) => (
								<tr key={JSON.stringify(row)}>
									{columns.map(([key, label]) => {
										const value = reference(display(row, key));
										return (
											<td
												data-label={label}
												key={key}
												className={
													numeric(key, label) ? "amount-cell" : undefined
												}
											>
												{cell?.(row, key, value) ??
													(key === "state" || key === "status" ? (
														<span className="state-pill" data-state={row[key]}>
															{value}
														</span>
													) : (
														value
													))}
												{[
													"exposure",
													"available",
													"remaining",
													"take_home",
													"corrected_net",
												].includes(key) && (
													<Ratio
														row={row}
														field={key}
														columns={columns.map((c) => c[0])}
													/>
												)}
											</td>
										);
									})}
									{showActionCol && (
										<td
											className="row-links"
											data-label={showInspect ? "Detail" : "Tautan"}
										>
											{showInspect && (
												<button
													type="button"
													className="inspect-row"
													onClick={() => setPicked(row)}
													aria-label={
														"Lihat detail " +
														reference(display(row, columns[0][0]))
													}
												>
													Lihat
												</button>
											)}
											{links?.(row).map(([href, label]) => (
												<a href={href} key={href}>
													{label}
												</a>
											))}
										</td>
									)}
								</tr>
							))}
						</tbody>
					</table>
				</ScrollableTable>
			) : (
				<div className="table-empty">
					Tidak ada baris yang cocok.{" "}
					<button
						type="button"
						onClick={() => {
							setGroup("");
							search("");
							document.getElementById(id)?.focus();
						}}
					>
						Hapus filter
					</button>
				</div>
			)}
			{lastPage > 0 && (
				<div className="table-pager">
					<button
						type="button"
						disabled={current === 0}
						onClick={() => setPage(current - 1)}
					>
						Sebelumnya
					</button>
					<span>
						Halaman {current + 1} dari {lastPage + 1}
					</span>
					<button
						type="button"
						disabled={current === lastPage}
						onClick={() => setPage(current + 1)}
					>
						Berikutnya
					</button>
				</div>
			)}
		</div>
	);
}
