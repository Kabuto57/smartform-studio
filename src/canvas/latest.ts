/** For async changes that can overlap (a slow load, then another choice): only the newest one is applied.
 *  `work` runs; if a newer call began meanwhile, nothing is applied and the result is false. Returns true once applied. */
export function latest() {
  let n = 0;
  return async function run<T>(work: () => Promise<T>, apply: (r: T) => void): Promise<boolean> {
    const me = ++n;
    let r: T;
    try { r = await work(); } catch (e) { if (me !== n) return false; throw e; }
    if (me !== n) return false;
    apply(r);
    return true;
  };
}
