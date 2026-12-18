import {ErrorHelp} from "./ErrorHelp";
import { useRef, useState } from "react";
import {
	demoRoles,
	type DemoDirectory,
	type DemoRole,
} from "../../../../shared/demo-accounts";

import { Icon, PortalBrand } from "./PortalShell";
import "./login.css";

type Credentials = { demoRole: DemoRole; password: string };
const cycles = ["MSDM", "Pengeluaran", "Produksi", "Pendapatan"] as const;
type Cycle = (typeof cycles)[number];
type Account = { title: string; task: string; cycles: readonly Cycle[] };
const accounts: Record<DemoRole, Account> = {
	hrd: {
		title: "HRD",
		task: "Rekrutmen, kinerja, dan payroll",
		cycles: ["MSDM"],
	},
	hrga: { title: "HRGA", task: "Kontrak, BPJS, dan cuti", cycles: ["MSDM"] },
	hse: { title: "HSE", task: "Pelatihan, K3, dan APD", cycles: ["MSDM"] },
	mandor: {
		title: "Mandor",
		task: "Presensi regu dan hasil panen",
		cycles: ["MSDM", "Produksi"],
	},
	finance: {
		title: "Finance",
		task: "Verifikasi gaji dan pembayaran",
		cycles: ["MSDM", "Pengeluaran", "Pendapatan"],
	},
	manajer: { title: "Manajemen", task: "Persetujuan dan evaluasi", cycles },
	pengadaan: {
		title: "Pengadaan",
		task: "Permintaan dan pesanan beli",
		cycles: ["Pengeluaran"],
	},
	gudang: {
		title: "Gudang",
		task: "Penerimaan dan stok barang",
		cycles: ["Pengeluaran", "Produksi", "Pendapatan"],
	},
	produksi: {
		title: "Produksi",
		task: "Pengolahan TBS per batch",
		cycles: ["Produksi"],
	},
	qc: {
		title: "QC",
		task: "Uji mutu dan rilis lot CPO/PK",
		cycles: ["Produksi", "Pendapatan"],
	},
	sales: {
		title: "Sales",
		task: "Kontrak, penawaran, dan pesanan penjualan",
		cycles: ["Pendapatan"],
	},
	treasury: {
		title: "Treasury",
		task: "Rekonsiliasi kas dan bank",
		cycles: ["MSDM", "Pengeluaran", "Pendapatan"],
	},
	akuntansi: {
		title: "Akuntansi",
		task: "Posting jurnal dan tutup buku",
		cycles,
	},
	auditor: { title: "Auditor", task: "Pemeriksaan dokumen dan jurnal", cycles },
	admin: {
		title: "Admin Sistem",
		task: "Master data dan periode",
		cycles,
	},
};
const tour: [DemoRole, string][] = [
	["hrd", "Buka payroll reguler Desember dan cocokkan 3 slip."],
	["pengadaan", "Buka Pesanan beli 01 untuk 2.000 kg tandan buah segar (TBS)."],
	["gudang", "Cocokkan Bukti terima 01 dengan tagihan pemasok."],
	[
		"produksi",
		"Buka Batch produksi 01. Cek minyak sawit mentah (CPO) dan inti sawit (PK).",
	],
	["qc", "Periksa rilis lot dan sisa karantina."],
	[
		"sales",
		"Buka Penjualan dan cocokkan pengiriman dengan bukti serah terima.",
	],
	["finance", "Buka Penjualan, lalu cocokkan dua invoice dengan sisa piutang."],
	["treasury", "Buka Rekonsiliasi bank dan periksa tiga mutasi Bank 01."],
	["akuntansi", "Bandingkan total debit dan kredit di buku besar."],
];
function Identity({ directory }: { directory?: DemoDirectory | null }) {
	return (
		<div className="sign-scene">
			<PortalBrand>
				<strong>PT Andira Agro Tbk</strong>
				<small>Perkebunan &amp; Pengolahan Kelapa Sawit</small>
			</PortalBrand>
			<div className="sign-caption">
				<p className="sign-kicker">Andira Agro Enterprise System</p>
				<p className="sign-heading">Dari kebun hingga laporan keuangan.</p>
				<p className="sign-copy">
					Telusuri pengadaan TBS, produksi CPO dan PK, penjualan, serta
					penggajian dalam satu sistem.
				</p>
				{directory && (
					<dl className="sign-stats">
						<div>
							<dt>Siklus bisnis</dt>
							<dd>{cycles.length}</dd>
						</div>
						<div>
							<dt>Unit kerja</dt>
							<dd>{directory.unitCount}</dd>
						</div>
						<div>
							<dt>Akun demo</dt>
							<dd>{directory.roles.length}</dd>
						</div>
					</dl>
				)}
			</div>
		</div>
	);
}
function DemoPicker({
	shared,
	roles,
	selected,
	busy,
	onPick,
}: {
	roles: DemoRole[];
	shared?: boolean;
	selected: DemoRole | null;
	busy: boolean;
	onPick: (role: DemoRole | null, moveFocus?: boolean) => void;
}) {
	const [filter, setFilter] = useState("");
	const matches = (role: DemoRole, value: string) =>
		!value || accounts[role].cycles.some((c) => c === value);
	const visible = roles.filter((role) => matches(role, filter));
	// In a cycle, list its dedicated operators before shared support roles.
	if (filter)
		visible.sort(
			(a, b) => accounts[a].cycles.length - accounts[b].cycles.length,
		);
	return (
		<div className="demo-picker">
			<div className="demo-top">
				<h2 id="demo-title">
					Akun demo{" "}
					<span aria-live="polite" aria-atomic="true">
						({visible.length})
					</span>
				</h2>
				<select
					aria-label="Filter siklus"
					disabled={busy}
					value={filter}
					onChange={(e) => {
						const next = e.target.value;
						setFilter(next);
						if (selected && !matches(selected, next)) onPick(null, false);
					}}
				>
					<option value="">Semua siklus</option>
					{cycles.map((c) => (
						<option key={c}>{c}</option>
					))}
				</select>
			</div>
			<fieldset className="demo-grid" aria-labelledby="demo-title">
				{visible.map((role) => (
					<button
						key={role}
						type="button"
						data-account={role}
						aria-pressed={selected === role}
						disabled={busy}
						onClick={() => onPick(role)}
					>
						<span className="demo-name">
							<strong>{accounts[role].title}</strong>
							{selected === role ? <Icon name="check" /> : <code>{role}</code>}
						</span>
						<span className="demo-task">{accounts[role].task}</span>
					</button>
				))}
			</fieldset>
			{!visible.length && (
				<output>Akun untuk siklus ini belum tersedia.</output>
			)}
			<p className="demo-note">
				<Icon name="support" />
				{shared
					? "Simulasi pendidikan independen, bukan situs resmi perusahaan. Perubahan terlihat oleh peserta lain."
					: "Sandi demo disiapkan otomatis. Perubahan data tersimpan di server lokal."}
			</p>
			<details className="demo-tour">
				<summary>
					<Icon name="route" />
					Panduan demo empat siklus
					<Icon name="chevron" />
				</summary>
				<p>
					Pilih langkah untuk menyiapkan akun. Gunakan unit PKS dan data
					Desember 2026. Keluar sebelum berganti peran.
				</p>
				<ol>
					{tour.map(([role, step]) => (
						<li key={role}>
							<button
								type="button"
								disabled={busy || !roles.includes(role)}
								onClick={() => {
									setFilter("");
									onPick(role);
								}}
							>
								<strong>{accounts[role].title}</strong>
								{step}
							</button>
						</li>
					))}
				</ol>
			</details>
			<a
				href="https://troverint.github.io/sia-andira/panduan/"
				className="guide-entry"
				target="_blank"
				rel="noopener noreferrer"
				aria-label="Daftar fitur dan bantuan dropdown (tab baru)"
			>
				Daftar fitur dan bantuan dropdown
			</a>
		</div>
	);
}
export function Login({
	busy,
	error,
	clearError,
	onSubmit,
}: {
	busy: boolean;
	error: string;
	clearError: () => void;
	onSubmit: (credentials: Credentials) => void;
}) {
	const directory: DemoDirectory = {
		roles: [...demoRoles],
		unitCount: 2,
		shared: true,
	};
	const [selected, setSelected] = useState<DemoRole | null>(null);
	const [password, setPassword] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const passwordInput = useRef<HTMLInputElement>(null);
	const form = useRef<HTMLFormElement>(null);
	function choose(role: DemoRole | null, moveFocus = true) {
		clearError();
		setSelected(role);
		if (!moveFocus) return;
		requestAnimationFrame(() => {
			passwordInput.current?.focus({ preventScroll: true });
			const bounds = form.current?.getBoundingClientRect();
			if (bounds && (bounds.top < 0 || bounds.bottom > window.innerHeight))
				form.current?.scrollIntoView({ block: "center" });
		});
	}
	return (
		<div className="sign-layout">
			<Identity directory={directory} />
			<div className="sign-panel" data-demo={directory !== null}>
				<div className="sign-inner">
					<p className="sign-kicker">Simulasi SIA Andira · Desember 2026</p>
					<h1>Masuk ke SIA Andira</h1>
					<p className="sign-lead" id="selected-role" aria-live="polite">
						{selected ? (
							<>
								Akun demo <strong>{accounts[selected].title}</strong> dipilih.
								Masukkan kata sandi lalu tekan Masuk.
							</>
						) : directory ? (
							"Pilih satu akun di bawah, masukkan kata sandi, lalu tekan Masuk. Gunakan data fiktif saja."
						) : (
							"Gunakan akun Anda untuk mengakses unit kerja."
						)}
					</p>
					<form
						ref={form}
						className="sign-form"
						onSubmit={(e) => {
							e.preventDefault();
							if (busy) return;
							if (selected && password)
								onSubmit({ demoRole: selected, password });
						}}
					>
						<div className="sign-field">
							<label htmlFor="login-password">Kata sandi</label>
							<div className="sign-password">
								<input
									ref={passwordInput}
									id="login-password"
									name="password"
									type={showPassword ? "text" : "password"}
									autoComplete="current-password"
									placeholder="Masukkan kata sandi akun"
									value={password}
									disabled={busy}
									required
									onChange={(e) => {
										clearError();
										setPassword(e.target.value);
									}}
								/>
								<button
									type="button"
									aria-label={
										showPassword
											? "Sembunyikan kata sandi"
											: "Tampilkan kata sandi"
									}
									aria-pressed={showPassword}
									disabled={busy}
									onClick={() => setShowPassword((v) => !v)}
								>
									<Icon name={showPassword ? "eyeOff" : "eye"} />
								</button>
							</div>
						</div>
						{error && (
							<p role="alert" className="sign-error">
								<ErrorHelp message={error} />
							</p>
						)}

						<button
							className="sign-submit"
							disabled={busy || !selected || !password}
							type="submit"
							aria-describedby={selected ? "selected-role" : undefined}
						>
							<Icon name="login" />
							{busy
								? "Memeriksa akun…"
								: selected
									? "Masuk sebagai " + accounts[selected].title
									: "Masuk"}
						</button>
					</form>
					{directory && (
						<DemoPicker
							roles={directory.roles}
							shared={directory.shared}
							selected={selected}
							onPick={choose}
							busy={busy}
						/>
					)}
				</div>
			</div>
		</div>
	);
}
