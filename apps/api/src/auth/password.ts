import { pbkdf2 } from "@noble/hashes/pbkdf2";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";

export const DEFAULT_DEMO_PASSWORD = "Andira2026!";
const PBKDF2_ITERATIONS = 10000;
const KEY_LENGTH = 32;

export const digest = (value: string) => bytesToHex(sha256(value));
export const randomUUID = () => crypto.randomUUID();
export const createHash = (name: string) => {
	if (name !== "sha256") throw Error("Unsupported algorithm");
	return { update: (value: string) => ({ digest: () => digest(value) }) };
};

function timingSafeEqual(a: Uint8Array, b: Uint8Array) {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
	return diff === 0;
}

export function hashPassword(password: string) {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const derived = pbkdf2(sha256, password, salt, {
		c: PBKDF2_ITERATIONS,
		dkLen: KEY_LENGTH,
	});
	return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

export function verifyPassword(password: string, stored: string) {
	const parts = stored.split("$");
	if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") return false;
	const iterations = Number(parts[1]);
	if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 500000)
		return false;
	try {
		const salt = hexToBytes(parts[2]);
		const expected = hexToBytes(parts[3]);
		const actual = pbkdf2(sha256, password, salt, {
			c: iterations,
			dkLen: expected.length,
		});
		return timingSafeEqual(actual, expected);
	} catch {
		return false;
	}
}
