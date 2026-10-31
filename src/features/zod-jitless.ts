import { z } from "zod";

// Browser only (imported by ReadyFlag, which every page renders): zod otherwise probes `new Function` once to decide
// on its compiled fast path. Under the nonce CSP (no 'unsafe-eval') that probe is refused and reported on every page
// although nothing breaks, which would bury real CSP reports. jitless skips the probe; forms are small, speed is equal.
z.config({ jitless: true });
