import { execFileSync } from 'node:child_process';
import path from 'node:path';
import * as ts from 'typescript';
import { buildSafeChildEnv } from '../../guardrails/secretRedactor';

export interface ExtractAstCompoundContextOptions {
  filePath: string;
  sourceText: string;
  targetLine: number;
  minLines?: number;
  maxLines?: number;
  maxLevels?: number;
}

export interface AstReturnStatement {
  line: number;
  text: string;
}

export interface AstCompoundContext {
  filePath: string;
  language: 'ts_js' | 'python' | 'other';
  targetLine: number;
  startLine: number;
  endLine: number;
  blockText: string;
  functionSignature: string | null;
  returnStatements: AstReturnStatement[];
}

const TS_JS_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);

function detectLanguage(filePath: string): 'ts_js' | 'python' | 'other' {
  const ext = path.extname(filePath).toLowerCase();
  if (TS_JS_EXTENSIONS.has(ext)) return 'ts_js';
  if (ext === '.py') return 'python';
  return 'other';
}

function clampLine(targetLine: number, totalLines: number): number {
  if (totalLines <= 0) return 1;
  return Math.max(1, Math.min(Math.trunc(targetLine), totalLines));
}

function compactSingleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

interface CandidateSpan {
  startLine: number;
  endLine: number;
  isFunction: boolean;
}

function selectCompoundSpan(
  ancestorsInnerToOuter: readonly CandidateSpan[],
  minLines: number,
  maxLines: number,
  maxLevels: number,
  totalLines: number,
  targetLine: number,
): CandidateSpan {
  const bounded = ancestorsInnerToOuter.slice(0, maxLevels);
  const inRange = bounded.filter((span) => {
    const count = span.endLine - span.startLine + 1;
    return count >= minLines && count <= maxLines;
  });
  if (inRange.length > 0) {
    return inRange.reduce((best, cur) =>
      cur.endLine - cur.startLine < best.endLine - best.startLine ? cur : best,
    );
  }

  const nearestFn =
    bounded.find((span) => span.isFunction && span.endLine - span.startLine + 1 <= maxLines) ??
    ancestorsInnerToOuter.find((span) => span.isFunction && span.endLine - span.startLine + 1 <= maxLines) ??
    bounded.find((span) => span.isFunction);
  if (nearestFn) {
    return nearestFn;
  }

  const underMax = bounded.filter((span) => span.endLine - span.startLine + 1 <= maxLines);
  if (underMax.length > 0) {
    return underMax[underMax.length - 1]!;
  }

  if (bounded.length > 0) {
    return bounded[0]!;
  }

  const half = Math.floor(Math.min(maxLines, 30) / 2);
  return {
    startLine: Math.max(1, targetLine - half),
    endLine: Math.min(Math.max(1, totalLines), targetLine + half),
    isFunction: false,
  };
}

function isTsFunctionNode(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

function isTsCompoundBlockNode(node: ts.Node): boolean {
  if (isTsFunctionNode(node)) return true;
  return (
    ts.isBlock(node) ||
    ts.isIfStatement(node) ||
    ts.isTryStatement(node) ||
    ts.isCatchClause(node) ||
    ts.isForStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node) ||
    ts.isSwitchStatement(node) ||
    ts.isCaseClause(node) ||
    ts.isDefaultClause(node) ||
    ts.isClassDeclaration(node)
  );
}

function extractTsFunctionSignature(fn: ts.FunctionLikeDeclaration, sourceFile: ts.SourceFile): string {
  const sourceText = sourceFile.text;
  const body = fn.body;
  const bodyStart = body ? body.getStart(sourceFile) : fn.getEnd();

  if ((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && fn.parent) {
    if (ts.isVariableDeclaration(fn.parent) && ts.isIdentifier(fn.parent.name)) {
      return compactSingleLine(sourceText.slice(fn.parent.getStart(sourceFile), bodyStart));
    }
    if (ts.isPropertyAssignment(fn.parent)) {
      return compactSingleLine(sourceText.slice(fn.parent.getStart(sourceFile), bodyStart));
    }
  }

  return compactSingleLine(sourceText.slice(fn.getStart(sourceFile), bodyStart));
}

const EXIT_CALL_REGEX =
  /\b(?:reply\.(?:send|status|code|redirect)|res\.(?:json|send|status|redirect|end))\s*\(/;

function collectTsReturnStatements(
  root: ts.Node,
  sourceFile: ts.SourceFile,
): AstReturnStatement[] {
  const returns: AstReturnStatement[] = [];

  const visit = (node: ts.Node): void => {
    if (node !== root && isTsFunctionNode(node)) {
      return;
    }
    if (ts.isReturnStatement(node)) {
      const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
      returns.push({ line, text: compactSingleLine(node.getText(sourceFile)) });
      return;
    }
    if (ts.isExpressionStatement(node)) {
      const text = compactSingleLine(node.getText(sourceFile));
      if (EXIT_CALL_REGEX.test(text)) {
        const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
        returns.push({ line, text });
        return;
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(root);
  return returns;
}

function extractTsAstContext(
  filePath: string,
  sourceText: string,
  targetLine: number,
  minLines: number,
  maxLines: number,
  maxLevels: number,
): AstCompoundContext {
  const lines = sourceText.split(/\r?\n/);
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);

  const lineSpan = (node: ts.Node): { startLine: number; endLine: number } => {
    const startLine = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    const endPos = Math.max(node.getStart(sourceFile), node.getEnd() - 1);
    const endLine = sourceFile.getLineAndCharacterOfPosition(endPos).line + 1;
    return { startLine, endLine };
  };

  const enclosingChainOuterToInner: ts.Node[] = [];
  const walk = (node: ts.Node): void => {
    if (node !== sourceFile) {
      const { startLine, endLine } = lineSpan(node);
      if (targetLine < startLine || targetLine > endLine) {
        return;
      }
      enclosingChainOuterToInner.push(node);
    }
    ts.forEachChild(node, walk);
  };
  walk(sourceFile);

  const compoundOuterToInner = enclosingChainOuterToInner.filter((node) => {
    if (!isTsCompoundBlockNode(node)) return false;
    // Skip a function's immediate `{ ... }` Block so the enclosing function node itself owns that level.
    if (ts.isBlock(node) && node.parent && isTsFunctionNode(node.parent)) {
      return false;
    }
    return true;
  });

  const compoundInnerToOuter: CandidateSpan[] = [...compoundOuterToInner]
    .reverse()
    .map((node) => ({
      ...lineSpan(node),
      isFunction: isTsFunctionNode(node),
    }));

  const selected = selectCompoundSpan(
    compoundInnerToOuter,
    minLines,
    maxLines,
    maxLevels,
    lines.length,
    targetLine,
  );

  const enclosingFn = [...enclosingChainOuterToInner].reverse().find(isTsFunctionNode);
  const functionSignature = enclosingFn ? extractTsFunctionSignature(enclosingFn, sourceFile) : null;

  const returnRoot: ts.Node =
    enclosingFn?.body ??
    [...compoundOuterToInner]
      .reverse()
      .find((n) => {
        const s = lineSpan(n);
        return s.startLine === selected.startLine && s.endLine === selected.endLine;
      }) ??
    sourceFile;

  const returnStatements = collectTsReturnStatements(returnRoot, sourceFile);
  const blockText = lines.slice(selected.startLine - 1, selected.endLine).join('\n');

  return {
    filePath,
    language: 'ts_js',
    targetLine,
    startLine: selected.startLine,
    endLine: selected.endLine,
    blockText,
    functionSignature,
    returnStatements,
  };
}

const PY_AST_CONTEXT_SCRIPT = String.raw`
import ast, json, sys

target_line = int(sys.argv[1])
src = sys.stdin.read()
lines = src.splitlines()
tree = ast.parse(src)

COMPOUND_TYPES = (
    ast.FunctionDef,
    ast.AsyncFunctionDef,
    ast.ClassDef,
    ast.If,
    ast.For,
    ast.AsyncFor,
    ast.While,
    ast.With,
    ast.AsyncWith,
    ast.Try,
)

chain = []

def walk(node):
    if isinstance(node, COMPOUND_TYPES):
        start = getattr(node, "lineno", 1)
        end = getattr(node, "end_lineno", start)
        if start <= target_line <= end:
            chain.append({
                "node": node,
                "startLine": start,
                "endLine": end,
                "isFunction": isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)),
            })
    for child in ast.iter_child_nodes(node):
        walk(child)

walk(tree)

enclosing_fn_entry = next((item for item in reversed(chain) if item["isFunction"]), None)
fn_signature = None
returns = []

if enclosing_fn_entry is not None:
    fn_node = enclosing_fn_entry["node"]
    sig_start = fn_node.lineno
    first_body_line = fn_node.body[0].lineno if fn_node.body else fn_node.end_lineno
    sig_lines = []
    for ln in range(sig_start, min(len(lines), first_body_line) + 1):
        txt = lines[ln - 1].strip()
        if ln == first_body_line and ln > sig_start:
            break
        sig_lines.append(txt)
        if txt.endswith(":"):
            break
    fn_signature = " ".join(sig_lines).strip()

    def collect_returns(body_nodes):
        for stmt in body_nodes:
            if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                continue
            if isinstance(stmt, ast.Return):
                seg = ast.get_source_segment(src, stmt)
                if not seg:
                    seg = lines[stmt.lineno - 1].strip() if 1 <= stmt.lineno <= len(lines) else "return"
                returns.append({"line": stmt.lineno, "text": " ".join(seg.split())})
                continue
            for field_name in ("body", "orelse", "finalbody", "handlers"):
                sub = getattr(stmt, field_name, None)
                if isinstance(sub, list):
                    if field_name == "handlers":
                        for h in sub:
                            collect_returns(getattr(h, "body", []))
                    else:
                        collect_returns(sub)

    collect_returns(fn_node.body)

print(json.dumps({
    "chain": [{"startLine": x["startLine"], "endLine": x["endLine"], "isFunction": x["isFunction"]} for x in chain],
    "functionSignature": fn_signature,
    "returnStatements": returns,
}))
`;

function extractPythonFallback(
  filePath: string,
  lines: readonly string[],
  targetLine: number,
  minLines: number,
  maxLines: number,
  maxLevels: number,
): AstCompoundContext {
  const defRegex = /^(\s*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/;
  const spans: Array<{ startLine: number; endLine: number; isFunction: boolean; signature: string }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const match = defRegex.exec(line);
    if (!match) continue;
    const indent = match[1]!.length;
    let endIdx = i;
    for (let j = i + 1; j < lines.length; j += 1) {
      const nextLine = lines[j]!;
      if (nextLine.trim() === '') continue;
      const nextIndent = nextLine.length - nextLine.trimStart().length;
      if (nextIndent <= indent && !nextLine.trimStart().startsWith('@')) {
        break;
      }
      endIdx = j;
    }
    const startLine = i + 1;
    const endLine = endIdx + 1;
    if (startLine <= targetLine && targetLine <= endLine) {
      spans.push({
        startLine,
        endLine,
        isFunction: true,
        signature: compactSingleLine(line),
      });
    }
  }

  const innerToOuter: CandidateSpan[] = [...spans]
    .reverse()
    .map(({ startLine, endLine, isFunction }) => ({ startLine, endLine, isFunction }));
  const selected = selectCompoundSpan(innerToOuter, minLines, maxLines, maxLevels, lines.length, targetLine);
  const fn = spans[spans.length - 1];
  const fnStart = fn?.startLine ?? selected.startLine;
  const fnEnd = fn?.endLine ?? selected.endLine;
  const returnStatements: AstReturnStatement[] = [];
  for (let ln = fnStart; ln <= fnEnd; ln += 1) {
    const trimmed = (lines[ln - 1] ?? '').trim();
    if (/^return\b/.test(trimmed)) {
      returnStatements.push({ line: ln, text: trimmed });
    }
  }

  return {
    filePath,
    language: 'python',
    targetLine,
    startLine: selected.startLine,
    endLine: selected.endLine,
    blockText: lines.slice(selected.startLine - 1, selected.endLine).join('\n'),
    functionSignature: fn?.signature ?? null,
    returnStatements,
  };
}

function extractPythonAstContext(
  filePath: string,
  sourceText: string,
  targetLine: number,
  minLines: number,
  maxLines: number,
  maxLevels: number,
): AstCompoundContext {
  const lines = sourceText.split(/\r?\n/);
  try {
    const stdout = execFileSync('python3', ['-c', PY_AST_CONTEXT_SCRIPT, String(targetLine)], {
      input: sourceText,
      env: buildSafeChildEnv(process.env, { PYTHONDONTWRITEBYTECODE: '1' }),
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 5_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout) as {
      chain: CandidateSpan[];
      functionSignature: string | null;
      returnStatements: AstReturnStatement[];
    };
    const innerToOuter = [...parsed.chain].reverse();
    const selected = selectCompoundSpan(
      innerToOuter,
      minLines,
      maxLines,
      maxLevels,
      lines.length,
      targetLine,
    );
    return {
      filePath,
      language: 'python',
      targetLine,
      startLine: selected.startLine,
      endLine: selected.endLine,
      blockText: lines.slice(selected.startLine - 1, selected.endLine).join('\n'),
      functionSignature: parsed.functionSignature,
      returnStatements: parsed.returnStatements,
    };
  } catch {
    return extractPythonFallback(filePath, lines, targetLine, minLines, maxLines, maxLevels);
  }
}

export function extractAstCompoundContext(
  options: ExtractAstCompoundContextOptions,
): AstCompoundContext {
  const minLines = options.minLines ?? 20;
  const maxLines = options.maxLines ?? 100;
  const maxLevels = options.maxLevels ?? 5;
  const lines = options.sourceText.split(/\r?\n/);
  const targetLine = clampLine(options.targetLine, lines.length);
  const language = detectLanguage(options.filePath);

  if (language === 'ts_js') {
    return extractTsAstContext(
      options.filePath,
      options.sourceText,
      targetLine,
      minLines,
      maxLines,
      maxLevels,
    );
  }
  if (language === 'python') {
    return extractPythonAstContext(
      options.filePath,
      options.sourceText,
      targetLine,
      minLines,
      maxLines,
      maxLevels,
    );
  }

  const half = Math.floor(Math.min(maxLines, 30) / 2);
  const startLine = Math.max(1, targetLine - half);
  const endLine = Math.min(Math.max(1, lines.length), targetLine + half);
  return {
    filePath: options.filePath,
    language: 'other',
    targetLine,
    startLine,
    endLine,
    blockText: lines.slice(startLine - 1, endLine).join('\n'),
    functionSignature: null,
    returnStatements: [],
  };
}
