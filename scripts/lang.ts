// `bun run lang`: whether every text of the interface has its English in src/lang/en.ts, as `lang.mjs` of Cotejo does. Ends with 1 if something is missing.
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { EN } from '../src/lang/en';

/** What seems Portuguese and is not a text of the interface: the folder in Koofr, the words by which a language is known, the note of the codebook, and the name of one, which is the same in both. */
const NOT_TEXT = [/^src\/lang\//, /koofr\.ts: \/Leitor do Stacks$/, /translate\.ts: (?:que|les|der|che) /, /edits\.ts: <p>This note /, /Settings\.tsx: Português \(Brasil\)$/];
const PORTUGUESE = /[à-öø-úÀ-ÖØ-Ú]|\s(?:de|do|da|dos|das|em|no|na|com|sem|para|por|que|uma?|os|as|ao|não)(?:\s|$)|^(?:de|do|da|em|no|na|com|sem|para|por|que|uma?|os|as|ao)\s/i;

const used = new Set<string>();
const problems: string[] = [];
const keyOf = (t: ts.TemplateLiteral) => (ts.isTemplateExpression(t) ? t.templateSpans.reduce((all, s, i) => `${all}{${i}}${s.literal.text}`, t.head.text) : t.text);
const holes = (text: string) => [...new Set(text.match(/\{\d+\}/g))].sort().join();

for (const name of (readdirSync('src', { recursive: true }) as string[]).map((f) => `src/${f.replaceAll('\\', '/')}`)) {
  if (!/\.tsx?$/.test(name) || NOT_TEXT.some((r) => r.test(name))) continue;
  const file = ts.createSourceFile(name, readFileSync(name, 'utf8'), ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const say = (node: ts.Node, what: string) => problems.push(`${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${what}`);
  const visit = (node: ts.Node) => {
    if (ts.isTaggedTemplateExpression(node) && /^trn?$/.test(node.tag.getText())) {
      const key = keyOf(node.template).trim();
      used.add(key);
      if (!Object.hasOwn(EN, key)) say(node, `without English: ${key}`);
      else if (holes(key) !== holes(EN[key])) say(node, `other gaps: ${key}`);
      if (ts.isTemplateExpression(node.template)) node.template.templateSpans.forEach((s) => visit(s.expression));
      return;
    }
    const text = ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : ts.isTemplateExpression(node) ? keyOf(node) : '';
    if (PORTUGUESE.test(text) && !ts.isImportDeclaration(node.parent) && !NOT_TEXT.some((r) => r.test(`${name}: ${text.trim()}`))) say(node, `outside of tr: ${text.trim().slice(0, 100)}`);
    ts.forEachChild(node, visit);
  };
  visit(file);
}
for (const key of Object.keys(EN)) if (!used.has(key)) problems.push(`src/lang/en.ts nobody uses: ${key}`);
console.log(problems.join('\n') || `${used.size} texts, all of them in English too.`);
process.exit(problems.length ? 1 : 0);
