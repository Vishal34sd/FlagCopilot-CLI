import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import type { ExposureFinding, ScanError } from '../types/index.js';
import { DEFAULT_IGNORE_DIRS } from '../utils/constants.js';

const JS_TS_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const SERVER_KEY_REGEX = /\bser\.[A-Za-z0-9_-]{12,}\b/g;

export interface ExposureScannerOptions {
  rootDir: string;
  extensions?: string[];
  ignoreDirs?: string[];
}

export interface ExposureScanOutput {
  findings: ExposureFinding[];
  filesScanned: number;
  filesSkipped: number;
  errors: ScanError[];
}

/**
 * Mask a secret or token so raw values are never printed, logged, or saved.
 */
export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 8) {
    return '****';
  }
  const prefixLen = trimmed.startsWith('ser.') ? 7 : 4;
  return `${trimmed.slice(0, prefixLen)}…${trimmed.slice(-4)}`;
}

/**
 * AST-based scanner that detects hardcoded Flagsmith server-side keys (`ser.*`)
 * inside JS/TS/JSX/TSX source files while ignoring comments.
 */
export class ExposureScanner {
  private rootDir: string;
  private extensions: Set<string>;
  private ignoreDirs: Set<string>;

  constructor(options: ExposureScannerOptions) {
    this.rootDir = options.rootDir;
    const requested = options.extensions ?? Array.from(JS_TS_EXTENSIONS);
    this.extensions = new Set(requested.filter((ext) => JS_TS_EXTENSIONS.has(ext)));
    this.ignoreDirs = new Set([
      ...DEFAULT_IGNORE_DIRS,
      ...(options.ignoreDirs ?? []),
    ]);
  }

  scan(): ExposureScanOutput {
    const findings: ExposureFinding[] = [];
    const errors: ScanError[] = [];
    let filesScanned = 0;
    let filesSkipped = 0;

    const files = this.collectFiles(this.rootDir);

    for (const filePath of files) {
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        const fileFindings = this.scanFile(filePath, content);
        findings.push(...fileFindings);
        filesScanned++;
      } catch (err) {
        errors.push({
          filePath: path.relative(this.rootDir, filePath),
          message: err instanceof Error ? err.message : String(err),
        });
        filesSkipped++;
      }
    }

    return { findings, filesScanned, filesSkipped, errors };
  }

  private collectFiles(dir: string): string[] {
    const files: string[] = [];
    if (!fs.existsSync(dir)) return files;

    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (this.ignoreDirs.has(entry.name) || entry.name.startsWith('.')) {
          continue;
        }
        files.push(...this.collectFiles(fullPath));
      } else if (entry.isFile() && this.extensions.has(path.extname(entry.name))) {
        files.push(fullPath);
      }
    }
    return files;
  }

  private scanFile(filePath: string, content: string): ExposureFinding[] {
    const ext = path.extname(filePath);
    let scriptKind = ts.ScriptKind.JS;
    if (ext === '.tsx') scriptKind = ts.ScriptKind.TSX;
    else if (ext === '.jsx') scriptKind = ts.ScriptKind.JSX;
    else if (ext === '.ts') scriptKind = ts.ScriptKind.TS;

    const sourceFile = ts.createSourceFile(
      filePath,
      content,
      ts.ScriptTarget.Latest,
      true,
      scriptKind
    );

    const relPath = path.relative(this.rootDir, filePath);
    const findings: ExposureFinding[] = [];

    const visit = (node: ts.Node): void => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        const text = node.text;
        SERVER_KEY_REGEX.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = SERVER_KEY_REGEX.exec(text)) !== null) {
          const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
          findings.push({
            source: 'frontend_code',
            filePath: relPath,
            line: line + 1,
            rule: 'hardcoded_server_key',
            confidence: 'high',
            maskedMatch: maskSecret(match[0]),
            message: `Possible exposure: hardcoded Flagsmith server-side key pattern (${maskSecret(match[0])}) found in source code.`,
          });
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
    return findings;
  }
}
