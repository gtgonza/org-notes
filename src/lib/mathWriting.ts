export interface FormulaEdit {
  text: string;
  start: number;
  end: number;
}

const templates: Record<string, string> = {
  frac: '\\frac{}{}', sqrt: '\\sqrt{}', sum: '\\sum_{}^{}', int: '\\int_{}^{}',
  prod: '\\prod_{}^{}', lim: '\\lim_{\\to }', log: '\\log_{}', text: '\\text{}',
  overline: '\\overline{}', hat: '\\hat{}', bar: '\\bar{}', vec: '\\vec{}',
  mathbb: '\\mathbb{}', mathrm: '\\mathrm{}', mathbf: '\\mathbf{}',
  matrix: '\\begin{pmatrix}{} & {} \\\\ {} & {}\\end{pmatrix}',
  bmatrix: '\\begin{bmatrix}{} & {} \\\\ {} & {}\\end{bmatrix}',
  cases: '\\begin{cases}{} & {} \\\\ {} & {}\\end{cases}',
  aligned: '\\begin{aligned}{} &= {} \\\\ {} &= {}\\end{aligned}',
};
const commands = [...Object.keys(templates),
  ...'alpha beta gamma delta epsilon varepsilon theta lambda mu sigma pi rho tau phi omega Delta Gamma Sigma Omega partial nabla infty approx equiv neq leq geq times cdot pm rightarrow to in subset cup cap forall exists sin cos tan exp ln left right'.split(' ')];

export function completions(text: string, pos: number) {
  const match = text.slice(0, pos).match(/\\([A-Za-z]+)$/);
  if (!match || text[pos - match[0].length - 1] === '\\') return [];
  const prefix = match[1];
  return commands.filter(name => name.startsWith(prefix))
    .sort((a,b) => Number(b === prefix) - Number(a === prefix)).slice(0, 6)
    .map(name => ({name, from: pos - match[0].length, source: templates[name] ?? '\\' + name}));
}

export function replaceFormula(text: string, start: number, end: number, source: string, offset = source.length): FormulaEdit {
  return {text: text.slice(0,start) + source + text.slice(end), start: start + offset, end: start + offset};
}

export function formulaPair(text: string, start: number, end: number, key: string): FormulaEdit | null {
  const pairs: Record<string, string> = {'{':'}', '(':')', '[':']'};
  if (text[start - 1] === '\\') return null;
  if (Object.hasOwn(pairs, key)) {
    const change = replaceFormula(text,start,end,key + text.slice(start,end) + pairs[key],1);
    change.end += end - start;
    return change;
  }
  if (start !== end) return null;
  if ('}])'.includes(key) && key === text[start]) return {text, start:start+1,end:start+1};
  if (key === 'Backspace' && start && text[start] && pairs[text[start-1]] === text[start]) {
    return replaceFormula(text,start-1,start+1,'');
  }
  return null;
}

// Locate argument boundaries in the current source, including nested fractions.
// Environment names are syntax, not editable argument stops.
export function argumentAt(text: string, pos: number, backwards: boolean): FormulaEdit | null {
  const stack: number[] = [];
  const fields: FormulaEdit[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] === '{') stack.push(i);
    if (text[i] !== '}' || !stack.length) continue;
    const open = stack.pop()!;
    if (!/\\(?:begin|end)$/.test(text.slice(Math.max(0,open-6),open))) fields.push({text, start:open+1,end:i});
  }
  fields.sort((a,b) => a.start - b.start);
  return (backwards ? fields.reverse() : fields).find(f => backwards ? f.end < pos : f.start > pos) ?? null;
}

export function unwrapFormula(source: string): string {
  const text = source.trim();
  for (const [open, close] of [['$$','$$'], ['\\[','\\]'], ['\\(','\\)'], ['$','$']]) {
    if (text.startsWith(open) && text.endsWith(close) && text.length > open.length + close.length) {
      return text.slice(open.length, -close.length).trim();
    }
  }
  return source;
}
