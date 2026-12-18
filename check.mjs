import assert from "node:assert/strict";
import worker from "./dist/server/index.js";
import { database } from "./mock-d1.mjs";
const DB = database();
const origin = "https://demo.invalid";
const password = "Andira2026!";
let cookie = "";
let count = 0,
	errors = 0;
async function api(path, body, expect = 200, headers = {}) {
	const r = await worker.fetch(
		new Request(origin + "/api/v1/" + path, {
			headers: { "x-andira-client": "portal", origin, cookie, ...headers },
			method: body === undefined ? "GET" : "POST",
			body: body === undefined ? undefined : JSON.stringify(body),
		}),
		{ DB },
	);
	const next = r.headers.get("set-cookie");
	if (next) cookie = next.split(";")[0];
	count++;
	const data = await r.json();
	if (r.status !== expect) {
		console.log("error", path, r.status, data.message);
		errors++;
	}
	return data;
}
const cycles = (await api("demo/cycles")).data;
assert.equal(cycles.length, 4);
const roles = (await api("auth/demo-accounts")).roles;
assert.equal(roles.length, 15);
await api("auth/me", undefined, 401);
await api("auth/login", { demoRole: "not_a_role" }, 403);
await api("auth/login", { demoRole: "admin" }, 401);
await api("auth/login", { demoRole: "admin", password: "wrong-password" }, 401);
for (const demoRole of roles) {
	await api("auth/login", { demoRole, password });
	const me = await api("auth/me");
	assert.equal(me.role, demoRole);
	assert.equal(me.unit, "PKS");
	await api("profile");
	if (demoRole === "akuntansi") {
		assert.ok(me.permissions.includes("period"));
		const lines = await api("accounting/journals");
		assert.ok("settlement_id" in lines[0]);
		assert.ok(
			lines.every(
				(row) =>
					row.document_number && row.document_number.trim() !== "Payroll",
			),
		);
	}
	if (demoRole === "finance") {
		const report = await api("sales/reports?asOf=2026-12-31");
		assert.equal(
			report.aging.reduce((n, r) => n + Number(r.outstanding), 0),
			1200000,
		);
		const bank = await api("finance");
		assert.equal(
			bank.banks.reduce((n, r) => n + Number(r.available), 0),
			4300000,
		);
	}
	if (demoRole === "hrd") {
		const dash = await api("payroll/dashboard");
		assert.equal(Number(dash.runs[0].net), 16150000);
	}
	await api("dashboard/access", undefined, demoRole === "admin" ? 200 : 403);
	for (const endpoint of {
		hrd: ["payroll/dashboard", "hr", "payroll", "payroll/runs/1", "support"],
		finance: [
			"payroll/dashboard",
			"finance",
			"payroll",
			"sales",
			"purchase",
			"sales/reports?asOf=2026-12-31",
		],
		admin: ["masters", "accounting/periods", "inventory/balances"],
		sales: ["sales"],
		gudang: ["inventory/movements", "documents", "purchase"],
		pengadaan: ["purchase"],
		produksi: ["production"],
		hse: ["support"],
		qc: ["production"],
		hrga: ["hr", "support"],
		manajer: ["production", "purchase", "sales", "support"],
		akuntansi: ["accounting/journals", "accounting/trial-balance"],
		auditor: ["reports"],
	}[demoRole] || [])
		await api(endpoint);
	await api("auth/logout", {});
	await api("auth/me", undefined, 401);
}
assert.equal(
	DB.db.prepare("select count(*) n from journal_entries").get().n,
	27,
);
assert.equal(
	DB.db.prepare("select sum(take_home) n from payroll_lines").get().n,
	16150000,
);
assert.equal(DB.db.prepare("pragma foreign_key_check").all().length, 0);
await api("auth/login", { demoRole: "gudang", password });
const master = Object.fromEntries(
	(await api("masters")).map((r) => [r.code, r.id]),
);
const create = {
	date: "2026-12-13",
	itemId: master.CPO,
	locationId: master.GD01,
	lot: "CHECK-SITE",
	qty: "2.125",
	amount: "1480.25",
	debitId: master["1101"],
	creditId: master["3101"],
};
const { id } = await api("documents", create);
assert.ok(id);
const doc = "documents/" + id;
await api(doc + "/submit", {}, 200, { "if-match": '"1"' });
await api(doc + "/approve", {}, 403, { "if-match": '"2"' });
await api("auth/login", { demoRole: "manajer", password });
await api(doc + "/approve", {}, 200, { "if-match": '"2"' });
await api("auth/login", { demoRole: "akuntansi", password });
const post = () =>
	api(doc + "/post", {}, 200, {
		"if-match": '"3"',
		"idempotency-key": "cloud-duplicate-check",
	});
await Promise.all([post(), post()]);
await post();
assert.equal(
	DB.db.prepare("select count(*) n from journal_entries").get().n,
	28,
);
assert.equal(
	DB.db
		.prepare("select sum(qty) n from stock_movements where lot='CHECK-SITE'")
		.get().n,
	2.125,
);
assert.equal(
	DB.db.prepare("select sum(debit-credit) n from journal_lines").get().n,
	0,
);
assert.equal(
	DB.db.prepare("select count(*) n from stage_document_series").get().n,
	0,
);
console.log({ count, errors });
assert.equal(errors, 0);
