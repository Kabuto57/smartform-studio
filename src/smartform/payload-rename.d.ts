import type { PayloadKey } from "../model";
/** The payload's `data` with a form's payloadKeys table applied (see payload-rename.js). */
export function lcPayloadKeys<T extends Record<string, unknown>>(data: T, table: PayloadKey[]): T;
