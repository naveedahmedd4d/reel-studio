/** Password length limits. Kept apart from password.ts so the browser can use them without Node's crypto. */
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 200;
