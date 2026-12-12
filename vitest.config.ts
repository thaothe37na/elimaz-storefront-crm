import { defineConfig } from 'vitest/config';
// src/**/*.test.ts: tests that sit next to the CRM client code (M5 plan, Task 210 onwards).
export default defineConfig({test:{include:['tests/*.test.ts','src/**/*.test.ts','scripts/*.test.ts']}});
