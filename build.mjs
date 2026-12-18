import { build } from "esbuild";
import {
	readFileSync as read,
	writeFileSync as write,
	mkdirSync,

	mkdtempSync,
} from "node:fs";
import { resolve, basename } from "node:path";
import { pagesPath, cloudAPI } from "./shared/pages.ts";
const pages = process.argv.includes("--pages");
const assets = pages ? pagesPath + "assets" : "/assets";
// Keep the same links and query parameters in both distributions. Only rewrite
// quoted workspace URLs at build time, never arbitrary text or API inputs.
const projectLinks = {
	name: "project-links",
	setup(builder) {
		builder.onLoad({ filter: /[\\/]apps[\\/]web[\\/]src[\\/].*\.tsx?$/ }, ({ path }) => ({
			contents: read(path, "utf8").replace(/(["'`])\/workspace(?=[?"'`])/g, "$1" + pagesPath),
			loader: path.endsWith(".tsx") ? "tsx" : "ts",
		}));
	},
};
const web = await build({
	entryPoints: ["apps/web/src/main.tsx"],
	bundle: true,
	format: "esm",
	jsx: "automatic",
	write: false,
	outdir: "web",
	minify: true,
	entryNames: "portal-[hash]",
	assetNames: "[name]-[hash]",
	publicPath: assets,
	plugins: pages ? [projectLinks] : [],
	loader: { ".jpg": "file", ".png": "file", ".woff2": "file" },
	define: {
		"process.env.NODE_ENV": '"production"',
		__ANDIRA_API_ORIGIN__: JSON.stringify(pages ? cloudAPI : ""),
	},
});
const content = {};
let html = read("apps/web/index.html", "utf8");
for (const f of web.outputFiles) {
	const p = assets + "/" + basename(f.path);
	if (p.endsWith(".js")) html = html.replace("/src/main.tsx", p);
	if (p.endsWith(".css"))
		html = html.replace(
			"</head>",
			'<link rel="stylesheet" href="' + p + '"></head>',
		);
	content[p] = Buffer.from(f.contents).toString("base64");
}
if (pages) {
	const csp = "default-src 'self'; connect-src " + cloudAPI + "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'";
	html = html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + csp + '"><meta name="referrer" content="no-referrer">');
	mkdirSync(".cache", { recursive: true });
	const output = mkdtempSync(resolve(".cache/public-"));
	mkdirSync(resolve(output, "assets"));
	for (const f of web.outputFiles) {
		if (!/\.(woff2|css|js|jpg|png)$/.test(f.path)) throw Error("Unexpected web file");
		if (f.path.endsWith(".js") && f.text.includes('/workspace?')) throw Error("Unmapped link");
		write(resolve(output, "assets", basename(f.path)), f.contents);
	}
	write(resolve(output, "index.html"), html);
	write(resolve(output, ".nojekyll"), "");
	const licenses = ["@fontsource-variable/plus-jakarta-sans", "react", "react-dom", "scheduler"]
		.map(name => name + "\n" + read(resolve("node_modules", name, "LICENSE"), "utf8"));
	write(resolve(output, "licenses.txt"), licenses.join("\n\n"));
	console.log(output);
	process.exit(0);
}
content["/workspace"] = Buffer.from(html).toString("base64");
mkdirSync("dist/server", { recursive: true });

await build({
	entryPoints: ["worker/index.ts"],
	bundle: true,
	format: "esm",
	target: "es2022",
	minify: true,
	outfile: "dist/server/index.js",
	alias: { "node:crypto": resolve("apps/api/src/auth/password.ts") },
	define: { RELEASE_FILES: JSON.stringify(content) },
});
console.log("Worker and", Object.keys(content).length, "web resources ready.");
