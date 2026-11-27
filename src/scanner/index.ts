import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import type { FlagReference, ScanResult, ScanError } from '../types/index.js';
import { FLAG_METHOD_PATTERNS, DEFAULT_IGNORE_DIRS } from '../utils/constants.js';

export interface ScannerOptions {
  rootDir: string;
  extensions: string[];
  ignoreDirs: string[];
  ignorePatterns: string[];
}

/**
 * AST-based code scanner that finds feature flag references in JS/TS files.
 *
 * Uses the TypeScript Compiler API to parse source files and walk the AST,
 * looking for calls like `flagsmith.hasFeature("flag_name")`.
 */
export class CodeScanner {
  private options: ScannerOptions;

  constructor(options: ScannerOptions) {
    this.options = {
      ...options,
      ignoreDirs: [
        ...new Set([...DEFAULT_IGNORE_DIRS, ...options.ignoreDirs]),
      ],
    };
  }

  /** Scan the configured directory and return all flag references */
  async scan(): Promise<ScanResult> {
    const start = Date.now();
    const references: FlagReference[] = [];
    const errors: ScanError[] = [];
    let filesScanned = 0;
    let filesSkipped = 0;

    const files = this.collectFiles(this.options.rootDir);

    for (const filePath of files) {
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        const fileRefs = this.scanFile(filePath, content);
        references.push(...fileRefs);
        filesScanned++;
      } catch (err) {
        errors.push({
          filePath,
          message: (err as Error).message,
        });
        filesSkipped++;
      }
    }

    return {
      references,
      filesScanned,
      filesSkipped,
      scanDurationMs: Date.now() - start,
      errors,
    };
  }

  /** Collect all files matching extensions, excluding ignored dirs */
  private collectFiles(dir: string): string[] {
    const files: string[] = [];

    if (!fs.existsSync(dir)) {
      return files;
    }

    const entries = fs.readdirSync(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (this.shouldIgnoreDir(entry.name)) {
          continue;
        }
        files.push(...this.collectFiles(fullPath));
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name);
        if (this.options.extensions.includes(ext)) {
          files.push(fullPath);
        }
      }
    }

    return files;
  }

  /** Check if a directory name should be ignored */
  private shouldIgnoreDir(name: string): boolean {
    return this.options.ignoreDirs.includes(name) || name.startsWith('.');
  }

  /** Scan a single file's AST for flag references */
  private scanFile(filePath: string, content: string): FlagReference[] {
    const references: FlagReference[] = [];

    // Determine script kind from extension
    const ext = path.extname(filePath);
    let scriptKind: ts.ScriptKind;
    switch (ext) {
      case '.tsx':
        scriptKind = ts.ScriptKind.TSX;
        break;
      case '.jsx':
        scriptKind = ts.ScriptKind.JSX;
        break;
      case '.ts':
        scriptKind = ts.ScriptKind.TS;
        break;
      case '.mjs':
      case '.cjs':
      case '.js':
      default:
        scriptKind = ts.ScriptKind.JS;
        break;
    }

    let sourceFile: ts.SourceFile;
    try {
      sourceFile = ts.createSourceFile(
        filePath,
        content,
        ts.ScriptTarget.Latest,
        true,
        scriptKind
      );
    } catch {
      // If parsing fails, return empty — don't crash
      return references;
    }

    const visit = (node: ts.Node): void => {
      // Look for call expressions: something.hasFeature("flag_name")
      if (ts.isCallExpression(node)) {
        const ref = this.extractFlagFromCall(node, sourceFile, filePath, content);
        if (ref) {
          references.push(ref);
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
    return references;
  }

  /** Extract a flag reference from a call expression, if it matches */
  private extractFlagFromCall(
    node: ts.CallExpression,
    sourceFile: ts.SourceFile,
    filePath: string,
    content: string
  ): FlagReference | null {
    let methodName: string | null = null;

    // Pattern 1: obj.method("flag") — property access
    if (ts.isPropertyAccessExpression(node.expression)) {
      methodName = node.expression.name.text;
    }
    // Pattern 2: method("flag") — direct call (less common but support it)
    else if (ts.isIdentifier(node.expression)) {
      methodName = node.expression.text;
    }

    if (!methodName || !FLAG_METHOD_PATTERNS.includes(methodName)) {
      return null;
    }

    // We expect at least one argument — the flag name
    if (node.arguments.length === 0) {
      return null;
    }

    const firstArg = node.arguments[0];

    // Check if this call is inside a comment — skip if so
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    const lineText = content.split('\n')[line] ?? '';
    const trimmed = lineText.trimStart();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
      return null;
    }

    // Static string literal
    if (ts.isStringLiteral(firstArg) || ts.isNoSubstitutionTemplateLiteral(firstArg)) {
      const flagName = firstArg.text;
      if (!flagName || flagName.length === 0) return null;

      const { line: ln, character: col } = sourceFile.getLineAndCharacterOfPosition(
        node.getStart(sourceFile)
      );

      return {
        flagName,
        filePath: path.relative(this.options.rootDir, filePath),
        line: ln + 1, // 1-indexed
        column: col + 1,
        methodName,
        isDynamic: false,
        snippet: lineText.trim(),
      };
    }

    // Dynamic reference — variable, expression, template literal with substitutions
    if (
      ts.isIdentifier(firstArg) ||
      ts.isTemplateExpression(firstArg) ||
      ts.isPropertyAccessExpression(firstArg) ||
      ts.isElementAccessExpression(firstArg) ||
      ts.isBinaryExpression(firstArg)
    ) {
      const { line: ln, character: col } = sourceFile.getLineAndCharacterOfPosition(
        node.getStart(sourceFile)
      );

      return {
        flagName: `<dynamic:${firstArg.getText(sourceFile)}>`,
        filePath: path.relative(this.options.rootDir, filePath),
        line: ln + 1,
        column: col + 1,
        methodName,
        isDynamic: true,
        snippet: lineText.trim(),
      };
    }

    return null;
  }
}
