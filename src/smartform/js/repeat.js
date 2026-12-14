// REPEATING ROWS. Added to the document script only for a form that has a repeating group (smartform/repeat.ts); the form's other scripts never see it.
// A group draws its largest number of rows; the rows past the smallest number are hidden (by their showIf rule on the counter box) until "+" is pressed.
//   lcRepeatData  one entry per group: id, n (the counter box: how many rows are shown), min, max, cols (the column ids; row 1's box is <col>, row r's is <col>_<r>), tip
//   lcRepeat(d)   shows the "-" button of every shown row past the smallest number, hides the others (runs when the form opens and after Reset form)
//   lcRepeatAdd(d, name)         "+": one more row, blank; at the most: says so
//   lcRepeatRemove(d, name)      "-" on a row: the later rows move up one, the last shown row is cleared and hidden
var lcRepeatData = __REPEAT__;
function lcRepeatCount(d, g) {
  var f = d.getField(g.n), n = f ? parseInt(String(f.value), 10) : g.min;
  if (isNaN(n) || n < g.min) n = g.min;
  if (n > g.max) n = g.max;
  return n;
}
function lcRepeatFind(id) {
  var i;
  for (i = 0; i < lcRepeatData.length; i++) if (lcRepeatData[i].id == id) return lcRepeatData[i];
  return null;
}
function lcRepeat(d) {
  var i, r, g, n, f;
  for (i = 0; i < lcRepeatData.length; i++) {
    g = lcRepeatData[i];
    n = lcRepeatCount(d, g);
    f = d.getField("__add_" + g.id);
    if (f) f.display = n >= g.max ? display.hidden : display.visible; // ("+" goes at the most)
    for (r = g.min + 1; r <= g.max; r++) {
      f = d.getField("__rm_" + g.id + "_" + r);
      if (f) f.display = r <= n ? display.visible : display.hidden;
    }
  }
}
function lcRepeatBoxes(d, g, r) {
  var out = [], k, id, f;
  for (k = 0; k < g.cols.length; k++) {
    id = r == 1 ? g.cols[k] : g.cols[k] + "_" + r;
    f = d.getField(id);
    if (f) out.push(f);
    f = d.getField(id + "__list");
    if (f) out.push(f);
  }
  return out;
}
function lcRepeatAdd(d, name) {
  var m = /^(?:[A-Z]+\.)?__add_(.+)$/.exec(String(name)), g = m && lcRepeatFind(m[1]), n, f;
  if (!g) return;
  n = lcRepeatCount(d, g);
  if (n >= g.max) { app.alert("At most " + g.max + " rows.", 3); return; }
  f = d.getField(g.n);
  if (f) f.value = String(n + 1);
  lcRepeat(d);
  if (typeof lcRules == "function") lcRules(d);
}
function lcRepeatRemove(d, name) {
  var m = /^(?:[A-Z]+\.)?__rm_(.+)_(\d+)$/.exec(String(name)), g = m && lcRepeatFind(m[1]), r = m ? parseInt(m[2], 10) : 0, n, k, j, from, to, f;
  if (!g) return;
  n = lcRepeatCount(d, g);
  if (n <= g.min || r < 1 || r > n) return;
  for (k = r; k < n; k++) {
    from = lcRepeatBoxes(d, g, k + 1);
    to = lcRepeatBoxes(d, g, k);
    for (j = 0; j < to.length && j < from.length; j++) to[j].value = from[j].value;
  }
  to = lcRepeatBoxes(d, g, n);
  for (j = 0; j < to.length; j++) to[j].value = "";
  f = d.getField(g.n);
  if (f) f.value = String(n - 1);
  lcRepeat(d);
  if (typeof lcRules == "function") lcRules(d);
}
lcRepeat(this);
