import { foundation } from "../apps/api/src/modules/routes.ts";
import { poolFor, initialise } from "./database.ts";
import { pagesOrigin } from "../shared/pages.ts";
const salesOrigin="https://sia-andira.tantoon.my.id";
const files = RELEASE_FILES;
const mime = {
	woff2: "font/woff2",
	css: "text/css; charset=utf-8",
	jpg: "image/jpeg",
	png: "image/png",
	js: "text/javascript; charset=utf-8",
};
const security = {
	"Cache-Control": "no-store",
	"X-Content-Type-Options": "nosniff",
	"X-Robots-Tag": "noindex, nofollow",
	"Content-Security-Policy":
		"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
	"Referrer-Policy": "no-referrer",
	"Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
const json = (data, status = 200, headers = {}) =>
	new Response(JSON.stringify(data), {
		status,
		headers: {
			...security,
			"Content-Type": "application/json; charset=utf-8",
			...headers,
		},
	});
function asset(path, head) {
	const type =
		path === "/workspace"
			? "text/html; charset=utf-8"
			: mime[path.split(".").pop()];
	const raw = head ? "" : atob(files[path]);
	const bin = new Uint8Array(raw.length);
	for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i);
	return new Response(head ? null : bin, {
		headers: {
			...security,
			"Content-Type": type,
			"Cache-Control":
				path === "/workspace" ? "no-store" : "public,max-age=86400,immutable",
		},
	});
}
function router() {
	const routes = [],
		hooks = [];
	function register(method) {
		return (path, handler) =>
			routes.push({ method, parts: path.split("/"), handler });
	}
	return {
		routes,
		hooks,
		get: register("GET"),
		post: register("POST"),
		patch: register("PATCH"),
		addHook(_, fn) {
			hooks.push(fn);
		},
		setErrorHandler(fn) {
			this.errorHandler = fn;
		},
	};
}
// The Pages UI uses a separate, tab-scoped demo session, never the cloud site's cookie.
export default {
	async fetch(request, env) {
		const url = new URL(request.url);
const origin = request.headers.get("origin");
		const partner=origin===salesOrigin && url.pathname.startsWith("/api/v1/");
// Partner uses the same demo API permissions as Pages, with isolated sessions.
const pages = partner || (origin === pagesOrigin && url.pathname.startsWith("/api/v1/"));
		if (!pages) {
			if (request.method === "OPTIONS" || (origin && origin !== url.origin && url.pathname.startsWith("/api/v1/")))
				return json({ message: "Akses ditolak." }, 403);
			return portal.fetch(request, env, false);
		}
		const cors = {
			"Access-Control-Allow-Origin": partner?salesOrigin:pagesOrigin,
			"Vary": "Origin",
		};
		if (request.method === "OPTIONS")
			return new Response(null, { status: 204, headers: {
				...cors,
				"Access-Control-Allow-Methods": "GET, POST, PATCH",
				"Access-Control-Allow-Headers": "Content-Type, X-Andira-Client, X-Andira-Session, If-Match, Idempotency-Key",
				"Access-Control-Max-Age": "600",
			}});
		const res = await portal.fetch(request, env, true);
		for (const [key, value] of Object.entries(cors)) res.headers.set(key, value);
		return res;
	},
};
const portal = {
	async fetch(request, env, pagesClient) {
		const url = new URL(request.url),
			path = url.pathname,
			method = request.method;
		if (path === "/" || path === "/login")
			return Response.redirect(url.origin + "/workspace", 302);
		if ((method === "GET" || method === "HEAD") && Object.hasOwn(files, path))
			return asset(path, method === "HEAD");
		if (
			!path.startsWith("/api/v1/") ||
			!["GET", "POST", "PATCH"].includes(method)
		)
			return json({ message: "Halaman tidak ditemukan." }, 404);
		if (
			method !== "GET" &&
			((!pagesClient && request.headers.get("origin") !== url.origin) ||
				request.headers.get("x-andira-client") !== "portal")
		)
			return json({ message: "Akses ditolak." }, 403);
		const req = {
			https: url.protocol === "https:",
			salesPartner:pagesClient && request.headers.get("origin")===salesOrigin,
			pagesClient,
			method,
			headers: Object.fromEntries(request.headers),
			query: Object.fromEntries(url.searchParams),
			params: {},
			body: undefined,
		};
		if (pagesClient) delete req.headers.cookie;
		if (method !== "GET" && request.body) {
			if (Number(request.headers.get("content-length")) > 524288)
				return json({ message: "Data terlalu besar." }, 413);
			const payload = await request.text();
			if (payload.length > 524288)
				return json({ message: "Data terlalu besar." }, 413);
			if (payload) {
				try {
					req.body = JSON.parse(payload);
				} catch {
					return json({ message: "Masukan tidak valid." }, 400);
				}
			}
		}
		const db = env.DB.withSession
			? env.DB.withSession("first-primary")
			: env.DB;
		const app = router();
		const reply = {
			headers: {},
			status: 200,
			value: undefined,
			code(n) {
				this.status = n;
				return this;
			},
			type(s) {
				return this.header("content-type", s);
			},
			header(k, v) {
				this.headers[k.toLowerCase()] = v;
				return this;
			},
			send(value) {
				this.value = value;
				return this;
			},
		};
		try {
			if (path === "/api/v1/auth/login" || path === "/api/v1/demo/cycles")
				await initialise(db);
			if (path === "/api/v1/demo/cycles")
				return json({
					data: (
						await db
							.prepare(
								"SELECT code,label FROM demo_cycles ORDER BY sort_order,code",
							)
							.all()
					).results,
				});
			await foundation(app, poolFor(db));
			const parts = path.slice(7).split("/");
			const route = app.routes.find(
				(r) =>
					r.method === method &&
					r.parts.length === parts.length &&
					r.parts.every((v, i) => v.startsWith(":") || v === parts[i]),
			);
			if (!route) return json({ message: "Menu tidak ditemukan." }, 404);
			route.parts.forEach((v, i) => {
				if (v.startsWith(":"))
					req.params[v.slice(1)] = decodeURIComponent(parts[i]);
			});
			for (const hook of app.hooks) await hook(req, reply);
			const result = await route.handler(req, reply);
			if (reply.headers["content-type"]?.startsWith("text/csv"))
				return new Response(result, {
					headers: { ...security, ...reply.headers },
				});
			return json(result ?? reply.value ?? {}, reply.status, reply.headers);
		} catch (e) {
			if (!e.statusCode)
				console.error("SIA", method, path.slice(0, 80), e.name);
			if (app.errorHandler) {
				app.errorHandler(e, req, reply);
				return json(reply.value, reply.status, reply.headers);
			}
			return json({ message: "Data latihan belum siap. Coba lagi." }, 503);
		}
	},
};
