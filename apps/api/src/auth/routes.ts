import { demoRoles } from "../../../../shared/demo-accounts.ts";
import { digest, verifyPassword } from "./password.ts";
import {
	sessionToken,
	actor,
	body,
	str,
	fail,
	transaction,
} from "../core/foundation.ts";
import { bytesToHex } from "@noble/hashes/utils";

// Public demo roles are independent of any personal or staff account.
export function authentication(app, pool) {
	app.get("/auth/demo-accounts", () => ({
		roles: demoRoles,
		unitCount: 2,
		shared: true,
	}));
	app.post("/auth/login", async (req, reply) => {
		const input = body(req);
		const keys = Object.keys(input);
		if (
			!keys.length ||
			keys.some((k) => !["demoRole", "email", "password"].includes(k))
		)
			fail(403, "Format permintaan masuk tidak valid.");
		const hasRole = input.demoRole !== undefined;
		const role = hasRole ? String(input.demoRole) : null;
		if (hasRole && !demoRoles.includes(role as (typeof demoRoles)[number]))
			fail(403, "Pilih salah satu kartu akun demo.");
		const email = role
			? `${role}@andira.test`
			: typeof input.email === "string"
				? input.email.trim().toLowerCase()
				: "";
		if (!email) fail(401, "Pilih akun demo atau masukkan email yang valid.");
		const password =
			typeof input.password === "string" ? input.password : "";
		if (!password) fail(401, "Kata sandi wajib diisi.");
		const db = pool.database;
		const found = await db
			.prepare(
				"SELECT u.id,u.password_hash,g.role_code,g.unit_code FROM users u JOIN user_roles g ON u.id=g.user_id WHERE u.active=1 AND u.email=? AND (? IS NULL OR g.role_code=?) AND g.unit_code='PKS' LIMIT 1",
			)
			.bind(email, role, role)
			.first();
		if (
			!found ||
			typeof found.password_hash !== "string" ||
			!verifyPassword(password, found.password_hash)
		)
			fail(401, "Kata sandi salah atau akun tidak aktif.");
		const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
		const result = await db.batch([
			db.prepare(
				"DELETE FROM sessions WHERE expires_at<=CURRENT_TIMESTAMP OR revoked=1",
			),
			db
				.prepare(
					"INSERT INTO sessions(token_hash,user_id,role_code,unit_code,expires_at) VALUES(?,?,?,?,datetime('now','+8 hours'))",
				)
				.bind(
					digest(req.salesPartner ? "sales-partner:" + token : token),
					found.id,
					found.role_code,
					found.unit_code,
				),
		]);
		if (result[1].meta.changes !== 1) fail(403, "Akun latihan belum aktif.");
		if (req.pagesClient) return { ok: true, session: token };
		const secure = req.https ? "; Secure" : "";
		reply.header(
			"Set-Cookie",
			"andira_session=" +
				token +
				"; Path=/" +
				secure +
				"; HttpOnly; SameSite=Strict; Max-Age=28800",
		);
		return { ok: true };
	});
	app.get("/auth/me", (req) => {
		if (!sessionToken(req)) fail(401, "Silakan masuk kembali.");
		return transaction(pool, async (db) => {
			const a = await actor(db, req);
			return {
				...a,
				assignments: await db.query(
					"SELECT role_code role,unit_code unit FROM user_roles WHERE user_id=?",
					[a.id],
				),
			};
		});
	});
	app.post("/auth/active-role", async (req) => {
		const { role, unit } = body(req);
		const result = await pool.database
			.prepare(
				"UPDATE sessions SET role_code=?,unit_code=? WHERE token_hash=? AND revoked=0 AND expires_at>CURRENT_TIMESTAMP AND EXISTS (SELECT 1 FROM user_roles g WHERE g.user_id=sessions.user_id AND g.role_code=? AND g.unit_code=?)",
			)
			.bind(str(role), str(unit), digest(sessionToken(req)), role, unit)
			.run();
		if (!result.meta.changes) fail(403, "Penugasan tidak tersedia.");
		return { ok: true };
	});
	app.post("/auth/password", () =>
		fail(403, "Akun latihan tidak menggunakan sandi pribadi."),
	);
	app.post("/auth/logout", async (req, reply) => {
		await pool.database
			.prepare("DELETE FROM sessions WHERE token_hash=?")
			.bind(digest(sessionToken(req)))
			.run();
		if (req.pagesClient) return { ok: true };
		const secure = req.https ? "; Secure" : "";
		reply.header(
			"Set-Cookie",
			"andira_session=; Path=/" +
				secure +
				"; HttpOnly; SameSite=Strict; Max-Age=0",
		);
		return { ok: true };
	});
}
