// Usage: node scripts/admin-hash.mjs staff@example.com
// Prompts for a password (not echoed) and prints one ADMIN_ACCOUNTS entry: email:salt:scrypt-hash.
import { randomBytes, scryptSync } from "node:crypto";
import { createInterface } from "node:readline";

const email = process.argv[2];
if (!email || !email.includes("@")) {
	console.error("Usage: node scripts/admin-hash.mjs <email>");
	process.exit(1);
}
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl._writeToOutput = () => {};
process.stdout.write("Mật khẩu (tối thiểu 12 ký tự): ");
rl.question("", (password) => {
	rl.close();
	process.stdout.write("\n");
	if (password.length < 12) {
		console.error("Mật khẩu quá ngắn.");
		process.exit(1);
	}
	const salt = randomBytes(16).toString("hex");
	console.log(`${email.toLowerCase()}:${salt}:${scryptSync(password, salt, 64).toString("hex")}`);
});
