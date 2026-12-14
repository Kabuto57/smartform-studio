import type { PayloadKey } from "../model";
/** The payload's `data` with a form's payloadKeys table applied (see payload-rename.js). */
export function lcPayloadKeys<T extends Record<string, unknown>>(data: T, table: PayloadKey[]): T;
/** A copy of `data` with "sf_code": code as its first key (see payload-rename.js). */
export function lcPayloadCode<T extends Record<string, unknown>>(data: T, code: string): T;
