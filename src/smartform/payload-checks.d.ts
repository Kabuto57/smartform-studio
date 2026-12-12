/** The payload's `data` with each single tick box in `ids` as cv[0] (ticked) or cv[1] (not ticked) (see payload-checks.js). */
export function lcPayloadChecks<T extends Record<string, unknown>>(data: T, ids: string[], cv: [string, string]): T;
