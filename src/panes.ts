// THE STUDIO'S COLUMNS: Form builder | Code | PDF, like Overleaf. Each pane has a title bar: its button collapses the
// pane to a thin strip (click the strip to open it again). Drag the line between two panes (or use the arrow keys on it) to change their widths.
// One pane always stays open.
import { resizer } from "./resizer";

/** Sets up every `.pane` in `main`. */
export function panes(main: HTMLElement) {
  const all = () => [...main.querySelectorAll<HTMLElement>(":scope > .pane:not([hidden])")];

  for (const pane of main.querySelectorAll<HTMLElement>(":scope > .pane")) {
    const toggle = pane.querySelector<HTMLButtonElement>(".pane-toggle")!;
    const flip = () => {
      const closing = !pane.classList.contains("collapsed");
      if (closing && all().filter(p => !p.classList.contains("collapsed")).length < 2) return; // keep one open
      pane.classList.toggle("collapsed", closing);
      toggle.setAttribute("aria-expanded", String(!closing));
      toggle.title = closing ? `Open ${pane.dataset.name}` : `Close ${pane.dataset.name}`;
      toggle.textContent = closing ? "›" : "‹";
      window.dispatchEvent(new Event("resize")); // the PDF redraws to its new width
    };
    toggle.onclick = flip;
    pane.querySelector(".pane-bar")!.addEventListener("click", e => { if (pane.classList.contains("collapsed") && e.target !== toggle) flip(); });
  }

  // A divider: the panes on either side share their combined width differently, each keeping at least 200 px.
  for (const split of main.querySelectorAll<HTMLElement>(":scope > .split")) {
    const sides = () => [prevPane(split), nextPane(split)] as const;
    const total = () => { const [l, r] = sides(); return (l?.getBoundingClientRect().width ?? 0) + (r?.getBoundingClientRect().width ?? 0); };
    resizer({
      bar: split, label: "Resize the panes", min: 200, def: 440, grow: 1, refit: false, lazy: true, // (the browser keeps the panes inside the window by itself)
      max: () => total() - 200,
      get: () => sides()[0]?.getBoundingClientRect().width ?? 0,
      set: w => { const [l, r] = sides(); if (l && r) { const rest = total() - w; l.style.flex = `0 0 ${w}px`; r.style.flex = `1 1 ${rest}px`; } },
      active: () => { const [l, r] = sides(); return !!l && !!r && !l.classList.contains("collapsed") && !r.classList.contains("collapsed"); },
      onChange: () => window.dispatchEvent(new Event("resize")),
    });
  }

  function prevPane(el: Element) { let p = el.previousElementSibling; while (p && !(p.classList.contains("pane") && !(p as HTMLElement).hidden)) p = p.previousElementSibling; return p as HTMLElement | null; }
  function nextPane(el: Element) { let p = el.nextElementSibling; while (p && !(p.classList.contains("pane") && !(p as HTMLElement).hidden)) p = p.nextElementSibling; return p as HTMLElement | null; }
}
