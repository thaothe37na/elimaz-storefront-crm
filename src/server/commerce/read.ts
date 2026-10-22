import { resolve } from "node:path";
import { type Config, createCommerce } from "./service";
// Server components use the same commerce boundary as HTTP; never import fixture DTOs into client code.
export function readCommerce() {
	return createCommerce({
		mode: (process.env.COMMERCE_MODE ?? "fixture") as Config["mode"],
		deployment: (process.env.DEPLOYMENT_STAGE ??
			"staging") as Config["deployment"],
		origin: process.env.APP_ORIGIN ?? "http://127.0.0.1:4175",
		dataDir: resolve(process.env.FIXTURE_DATA_DIR ?? ".fixture-data"),
	});
}
