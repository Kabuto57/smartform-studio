// Opening a form that came from outside (a saved copy, an imported PDF, another version): cleanForm makes it safe, its pictures are loaded,
// a dry run draws it and reviews it, and only then is it swapped in together with whatever `apply` sets with it. Any failure leaves the previous form; the newest of
// overlapping opens wins, so a slow older one that finishes later changes nothing.
import type { Template } from "../model";
import { cleanForm } from "./clean-form";
import { layout } from "./layout";
import { pagesSvg } from "./render";
import { review } from "./review";
import { latest } from "./latest";

export interface OpenerDeps {
  load: (t: Template) => Promise<void>; // reads the form's pictures
  set: (t: Template) => void;           // makes it the open form
  fail: (message: string) => void;      // tells the person; the caller puts the selectors back
  check?: (t: Template) => void;        // proves the form can be drawn; throws if not (default: dryRun)
  newest?: ReturnType<typeof latest>;   // the ordering to share with other changes that must not be overtaken by (or overtake) an open
}
/** Draws the form the way the canvas will (layout, review, the page drawings) without showing it; throws if any step cannot.
 *  (The PDF writer is left out: it takes about 100 ms on the largest form and only refuses things the review already names, like repeated keys.) */
export function dryRun(t: Template) {
  const laid = layout(t, {});
  review(t, laid);
  pagesSvg(laid);
}
/** Returns open(form, apply?): true when this call opened its form, false when it failed or a newer open took over. */
export function opener({ load, set, fail, check = dryRun, newest = latest() }: OpenerDeps) {
  return async (next: Template, apply: () => void = () => {}): Promise<boolean> => {
    try {
      const clean = cleanForm(next);
      return await newest(async () => { await load(clean); check(clean); }, () => { set(clean); apply(); });
    } catch (err) {
      fail((err as Error).message);
      return false;
    }
  };
}
