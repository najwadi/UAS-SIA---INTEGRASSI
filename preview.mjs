import { createServer } from "node:http";
import worker from "./dist/server/index.js";
import { database } from "./mock-d1.mjs";
import {mkdirSync} from "node:fs";
const port=Number(process.env.PORT||5198);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error("PORT harus 1024–65535");
const host="127.0.0.1:"+port;
const allowTunnel=process.env.ALLOW_TUNNEL==="1";
const tunnelPattern=/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:trycloudflare\.com|ngrok-free\.app|ngrok-free\.dev|ngrok\.io|cfargotunnel\.com)(?::\d+)?$/i;
function isAllowedHost(reqHost){
	if(!reqHost)return false;
	if(reqHost===host)return true;
	if(!allowTunnel)return false;
	if(reqHost==="localhost:"+port)return true;
	if(process.env.TUNNEL_HOST && reqHost.toLowerCase()===process.env.TUNNEL_HOST.toLowerCase())return true;
	return tunnelPattern.test(reqHost);
}
const dir=process.env.DATA_DIR||"data";
mkdirSync(dir,{recursive:true});
const DB=database(dir+"/andira.sqlite");
export const server = createServer(async (req, res) => {
	try {
		const reqHost=String(req.headers.host||"");
		const forwardedProto=allowTunnel
			? String(req.headers["x-forwarded-proto"]||"").split(",")[0].trim().toLowerCase()
			: "";
		const proto=forwardedProto==="https"?"https":"http";
		const expectedOrigin=proto+"://"+reqHost;
		if(!isAllowedHost(reqHost) || (req.headers.origin && req.headers.origin!==expectedOrigin)){res.writeHead(403);res.end();return}
		const body = [];
		for await (const chunk of req) body.push(chunk);
		const request = new Request(expectedOrigin + req.url, {
			method: req.method,
			headers: req.headers,
			body: body.length ? Buffer.concat(body) : undefined,
		});
		const r = await worker.fetch(request, { DB });
		res.writeHead(r.status, Object.fromEntries(r.headers));
		res.end(Buffer.from(await r.arrayBuffer()));
	} catch (err) {
		console.error(err.message);
		res.writeHead(500);
		res.end();
	}
});
server.listen(port, "127.0.0.1", () => console.log("SIA Andira → http://"+host+"/workspace"+(allowTunnel?" (ALLOW_TUNNEL=1 aktif)":"")));


