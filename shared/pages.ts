// Only the published demo UI is allowed to call the demo API from another origin.
const env =
	typeof process !== "undefined" && process.env ? process.env : {};
export const pagesOrigin =
	env.ANDIRA_PAGES_ORIGIN || "https://troverint.github.io";
export const pagesPath = env.ANDIRA_PAGES_PATH || "/sia-andira/";
export const cloudAPI =
	env.ANDIRA_CLOUD_API || "https://sia-andira.andira-public-demo.workers.dev";


