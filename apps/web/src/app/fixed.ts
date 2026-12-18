// Sales quantities use three decimal places. Payroll and bank values use two.
// Keep exact decimal strings at the form boundary, including partial transactions.
export function parseUnits(value: unknown, places = 2): bigint | null {
	if (value === null || value === undefined) return null;
	const text = String(value).trim();
	if (!text) return null;
	const parts = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
	if (!parts) return null;
	const rawFraction = parts[3] ?? "";
	if (rawFraction.length > places && /[^0]/.test(rawFraction.slice(places)))
		return null;
	const fraction = rawFraction.padEnd(places, "0").slice(0, places);
	return BigInt(parts[1] + parts[2] + fraction);
}
export function units(value: unknown, places = 2) {
	return parseUnits(value, places) ?? 0n;
}
export function fixed(n: bigint, places = 2) {
	const digits = String(n < 0n ? -n : n).padStart(places + 1, "0");
	return (n < 0n ? "-" : "") + digits.slice(0, -places) + "." + digits.slice(-places);
}
export function lesser(a: bigint, b: bigint) {
	return a < b ? a : b;
}
