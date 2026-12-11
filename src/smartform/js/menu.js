var PAGES = __PAGES__;
var TITLES = __TITLES__;
function lcPageOf(f) {
  var p = f ? f.page : -1, best = -1, i;
  if (typeof p == "number") return p;
  if (p && typeof p.length == "number") {
    for (i = 0; i < p.length; i++) if (typeof p[i] == "number" && p[i] > best) best = p[i];
  }
  return best;
}
function menuSpawn(d, name, nPage) {
  var template = null, firstError = null;
  try {
    template = d.getTemplate ? d.getTemplate(name) : null;
    if (template) { template.spawn({nPage: nPage, bRename: false, bOverlay: false}); return; }
  } catch (e) { firstError = e; }
  try {
    if (typeof d.spawnPageFromTemplate == "function") { d.spawnPageFromTemplate(name, nPage, false, false); return; }
  } catch (e2) { firstError = e2; }
  throw new Error("could not add the page " + name + (firstError ? " (" + firstError + ")" : ""));
}
var lcAllowClean = 0;   // only menuGoBack sets it (to the time, in ms): the page 0 Page Open action deletes the form's pages only within 5 s of it
var MENU_BUSY = false;      // a cleanup is running (a delete inside it can fire Page Open again)
function menuOpenCode(d) {   // the code of the form whose pages are in the PDF now ("" if none)
  for (var c in PAGES) {
    try { if (lcPageOf(d.getField(c + ".__qr")) >= 1) return c; } catch (e) {}
  }
  return "";
}
function menuHasAnswers(d, code) {   // has this form any answer different from its start value?
  for (var i = 0; i < d.numFields; i++) {
    var n = d.getNthFieldName(i);
    if (n.indexOf(code + ".") != 0 || n.indexOf("__") >= 0) continue;
    try {
      var f = d.getField(n);
      if (f && f.type != "button" && String(f.value) != String(f.defaultValue)) return true;
    } catch (e) {}
  }
  return false;
}
function menuCleanup(d) {   // never alerts; returns the number of pages left after the menu
  if (MENU_BUSY) return d.numPages - 1;
  MENU_BUSY = true;
  var calculateWas = d.calculate;
  try {
    var codes = [], c, i;
    for (c in PAGES) {
      try { if (lcPageOf(d.getField(c + ".__qr")) >= 1) codes.push(c); } catch (e) {}
    }
    for (i = d.numPages - 1; i >= 1; i--) {
      try { d.deletePages(i); } catch (e) {}
    }
    d.calculate = false;
    try { if (codes.length) d.resetForm(codes); } catch (e) {}
  } finally {
    d.calculate = calculateWas;
    MENU_BUSY = false;
  }
  return d.numPages - 1;
}
function menuPageOpen(d) {   // the menu page's Page Open action: it also fires on scrolling, zoom, the bookmark, reopening
  var t = lcAllowClean;
  lcAllowClean = 0;
  if (!t || new Date().getTime() - t > 5000) return;   // no Yes just now (a stuck flag is too old to count)
  var was = menuOpenCode(d);
  if (was != "" && menuHasAnswers(d, was)) return;      // after a real Yes the form was just cleared: answers mean the person came back to it
  menuCleanup(d);
}
function openForm(d, code) {
  var step = "start";
  try {
    lcAllowClean = 0;
    if (d.getField("ACCEPT").value == "Off") {
      app.alert("Please tick the box to agree to the Bank's terms and conditions.", 3);
      return;
    }
    if (d.numPages > 1) {
      var was = menuOpenCode(d);
      if (was != "" && menuHasAnswers(d, was) &&
          app.alert("Opening a form will clear all your answers on " + TITLES[was] + ". Continue?", 2, 2) != 4) return;
      if (menuCleanup(d) > 0) {
        app.alert("The PDF viewer could not remove the pages of the form that was open before, so no other form can be opened. Please close this PDF without saving, then open it again.", 1);
        return;
      }
    }
    for (var k = 0; k < PAGES[code]; k++) {
      step = "add page " + (k + 1);
      menuSpawn(d, code + "_" + k, 1 + k);
    }
    step = "go to the form";
    d.pageNum = 1;
    try { d.calculateNow(); } catch (e) {}
  } catch (e) {
    app.alert("This PDF viewer would not open " + TITLES[code] + " (step " + step + ", " + e.name + ": " + e.message + "). Viewer: " +
              app.viewerType + " " + app.viewerVersion + ".", 1);
  }
}
function menuGoBack(d, code) {   // what runs after Yes: clear the form, allow the cleanup, go to page 0 (its Page Open deletes the pages)
  try { d.resetForm([code]); } catch (e) {}
  lcAllowClean = new Date().getTime();
  try { d.pageNum = 0; } catch (e) { lcAllowClean = 0; throw e; }
}
function menuBack(d, code) {
  if (app.alert("Going back to the main menu will clear all your answers on this form. Continue?", 2, 2) != 4) return;
  menuGoBack(d, code);
}
function menuBookmark(d) {   // the Main menu bookmark: with a form open it is the Main menu button, else just page 0
  var code = d.numPages > 1 ? menuOpenCode(d) : "";
  if (code != "") menuBack(d, code);
  else d.pageNum = 0;
}
