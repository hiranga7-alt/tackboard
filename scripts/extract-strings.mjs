import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
const files = process.argv.slice(2);
const out = new Map();
const add = (s, f) => { s = s.replace(/\s+/g, " ").trim(); if (!s || !/[A-Za-z]{2}/.test(s) || s.length > 400) return; if (/^[\w.-]+$/.test(s) && !/^[A-Z][a-z]/.test(s) && !/ /.test(s)) return; if (!out.has(s)) out.set(s, f); };
const ATTR = new Set(["title","aria-label","placeholder","label","alt","description"]);
const KEYS = new Set(["label","title","hint","desc","group","name","text"]);
for (const f of files) {
  const src = ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (n) => {
    if (ts.isJsxText(n)) add(n.text, f);
    else if (ts.isJsxAttribute(n) && n.initializer && ATTR.has(n.name.getText())) {
      const i = n.initializer;
      if (ts.isStringLiteral(i)) add(i.text, f);
      else if (ts.isJsxExpression(i) && i.expression) collect(i.expression, f);
    } else if (ts.isJsxExpression(n) && n.expression && (ts.isStringLiteral(n.expression) || ts.isConditionalExpression(n.expression) || ts.isTemplateExpression(n.expression) || ts.isNoSubstitutionTemplateLiteral(n.expression))) collect(n.expression, f);
    else if (ts.isPropertyAssignment(n) && KEYS.has(n.name.getText()) && (ts.isStringLiteral(n.initializer) || ts.isTemplateExpression(n.initializer))) collect(n.initializer, f);
    else if (ts.isCallExpression(n) && /^(setToast|setMsg|setErr|setBusy|setMessage|onError|toast)$/.test(n.expression.getText())) for (const a of n.arguments) collect(a, f);
    else if (ts.isNewExpression(n) && n.expression.getText() === "Error" && n.arguments) for (const a of n.arguments) collect(a, f);
    ts.forEachChild(n, visit);
  };
  const collect = (e, f) => {
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) add(e.text, f);
    else if (ts.isTemplateExpression(e)) { let s = e.head.text; e.templateSpans.forEach((sp, i) => s += `{${i}}` + sp.literal.text); add(s, f); }
    else if (ts.isConditionalExpression(e)) { collect(e.whenTrue, f); collect(e.whenFalse, f); }
    else if (ts.isBinaryExpression(e)) { collect(e.left, f); collect(e.right, f); }
    else if (ts.isParenthesizedExpression(e)) collect(e.expression, f);
  };
  visit(src);
}
fs.writeFileSync("/tmp/strings.json", JSON.stringify([...out.keys()], null, 0));
console.log(out.size);
