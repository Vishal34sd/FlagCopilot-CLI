import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import type { JsonKeyAccess, JsonShapeUsage, ScanError } from '../types/index.js';
import { DEFAULT_IGNORE_DIRS } from '../utils/constants.js';

const VALUE_METHOD_PATTERNS = new Set([
  'getValue',
  'getFeatureValue',
  'get_value',
  'get_feature_value',
]);

const JS_TS_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);

export interface JsonShapeScannerOptions {
  rootDir: string;
  extensions?: string[];
  ignoreDirs?: string[];
}

export interface JsonShapeScanOutput {
  usages: JsonShapeUsage[];
  filesScanned: number;
  filesSkipped: number;
  errors: ScanError[];
}

interface RawFlagVar {
  flagName: string;
  isDynamic: boolean;
}

/**
 * AST-based scanner that finds `JSON.parse` calls on Flagsmith flag values
 * and extracts top-level keys accessed via property access, destructuring,
 * or same-scope variables.
 */
export class JsonShapeScanner {
  private rootDir: string;
  private extensions: Set<string>;
  private ignoreDirs: Set<string>;

  constructor(options: JsonShapeScannerOptions) {
    this.rootDir = options.rootDir;
    const requested = options.extensions ?? Array.from(JS_TS_EXTENSIONS);
    this.extensions = new Set(requested.filter((ext) => JS_TS_EXTENSIONS.has(ext)));
    this.ignoreDirs = new Set([
      ...DEFAULT_IGNORE_DIRS,
      ...(options.ignoreDirs ?? []),
    ]);
  }

  scan(): JsonShapeScanOutput {
    const usages: JsonShapeUsage[] = [];
    const errors: ScanError[] = [];
    let filesScanned = 0;
    let filesSkipped = 0;

    const files = this.collectFiles(this.rootDir);

    for (const filePath of files) {
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        const fileUsages = this.scanFile(filePath, content);
        usages.push(...fileUsages);
        filesScanned++;
      } catch (err) {
        errors.push({
          filePath: path.relative(this.rootDir, filePath),
          message: err instanceof Error ? err.message : String(err),
        });
        filesSkipped++;
      }
    }

    return { usages, filesScanned, filesSkipped, errors };
  }

  private collectFiles(dir: string): string[] {
    const files: string[] = [];
    if (!fs.existsSync(dir)) {
      return files;
    }

    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (this.ignoreDirs.has(entry.name) || entry.name.startsWith('.')) {
          continue;
        }
        files.push(...this.collectFiles(fullPath));
      } else if (entry.isFile()) {
        if (this.extensions.has(path.extname(entry.name))) {
          files.push(fullPath);
        }
      }
    }
    return files;
  }

  private scanFile(filePath: string, content: string): JsonShapeUsage[] {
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
    const usages: JsonShapeUsage[] = [];

    const scanScope = (
      scopeNode: ts.Node,
      inheritedRawVars: Map<string, RawFlagVar>,
      inheritedParsedVars: Map<string, JsonShapeUsage>
    ): void => {
      const rawVars = new Map<string, RawFlagVar>(inheritedRawVars);
      const parsedVars = new Map<string, JsonShapeUsage>(inheritedParsedVars);

      const visit = (node: ts.Node): void => {
        // Create nested scope for functions/arrows/methods so same-scope vars stay accurate
        if (
          node !== scopeNode &&
          (ts.isFunctionDeclaration(node) ||
            ts.isFunctionExpression(node) ||
            ts.isArrowFunction(node) ||
            ts.isMethodDeclaration(node))
        ) {
          scanScope(node, rawVars, parsedVars);
          return;
        }

        // 1. Track variable declarations:
        //    const raw = flagsmith.getValue("flag")
        //    const cfg = JSON.parse(...)
        //    const { a, b } = JSON.parse(...) or const { a, b } = cfg
        if (ts.isVariableDeclaration(node) && node.initializer) {
          const init = this.unwrapExpression(node.initializer);

          // Direct assignment from flagsmith.getValue(...)
          const directFlag = this.extractFlagValueCall(init, sourceFile);
          if (directFlag && ts.isIdentifier(node.name)) {
            rawVars.set(node.name.text, directFlag);
          }

          // Assignment from JSON.parse(...)
          if (this.isJsonParseCall(init)) {
            const flagRef = this.resolveJsonParseFlag(init, rawVars, sourceFile);
            if (flagRef) {
              const { line, character } = sourceFile.getLineAndCharacterOfPosition(
                init.getStart(sourceFile)
              );
              const usage: JsonShapeUsage = {
                flagName: flagRef.flagName,
                isDynamic: flagRef.isDynamic,
                filePath: relPath,
                line: line + 1,
                column: character + 1,
                keys: [],
                hasDynamicKeyAccess: false,
                parseTargetUnknown: false,
              };
              usages.push(usage);

              if (ts.isIdentifier(node.name)) {
                parsedVars.set(node.name.text, usage);
              } else if (ts.isObjectBindingPattern(node.name)) {
                this.extractDestructuredKeys(node.name, usage, sourceFile);
              }
              return;
            }
          }

          // Destructuring from an existing parsed variable: const { a, b } = cfg
          if (ts.isIdentifier(init) && parsedVars.has(init.text)) {
            const usage = parsedVars.get(init.text)!;
            if (ts.isObjectBindingPattern(node.name)) {
              this.extractDestructuredKeys(node.name, usage, sourceFile);
            } else if (ts.isIdentifier(node.name)) {
              // Alias: const alias = cfg
              parsedVars.set(node.name.text, usage);
            }
          }
        }

        // 2. Direct JSON.parse(...) not inside VariableDeclaration initializer
        //    e.g. JSON.parse(flagsmith.getValue("x")).foo
        if (this.isJsonParseCall(node)) {
          const parent = node.parent;
          const isVarInit =
            ts.isVariableDeclaration(parent) &&
            this.unwrapExpression(parent.initializer!) === node;

          if (!isVarInit) {
            const flagRef = this.resolveJsonParseFlag(node, rawVars, sourceFile);
            if (flagRef) {
              const { line, character } = sourceFile.getLineAndCharacterOfPosition(
                node.getStart(sourceFile)
              );
              const usage: JsonShapeUsage = {
                flagName: flagRef.flagName,
                isDynamic: flagRef.isDynamic,
                filePath: relPath,
                line: line + 1,
                column: character + 1,
                keys: [],
                hasDynamicKeyAccess: false,
                parseTargetUnknown: false,
              };
              this.extractDirectAccessFromParent(node, usage, sourceFile);
              if (usage.keys.length === 0 && !usage.hasDynamicKeyAccess) {
                usage.parseTargetUnknown = true;
              }
              usages.push(usage);
              return;
            }
          }
        }

        // 3. Property access on a parsed variable: cfg.foo or cfg?.foo
        if (ts.isPropertyAccessExpression(node)) {
          const target = this.unwrapExpression(node.expression);
          if (ts.isIdentifier(target) && parsedVars.has(target.text)) {
            const usage = parsedVars.get(target.text)!;
            const { line, character } = sourceFile.getLineAndCharacterOfPosition(
              node.name.getStart(sourceFile)
            );
            usage.keys.push({
              key: node.name.text,
              line: line + 1,
              column: character + 1,
              isOptional: Boolean(node.questionDotToken),
              accessType: 'property',
            });
          }
        }

        // 4. Element access on a parsed variable: cfg['foo'] or cfg[dyn]
        if (ts.isElementAccessExpression(node)) {
          const target = this.unwrapExpression(node.expression);
          if (ts.isIdentifier(target) && parsedVars.has(target.text)) {
            const usage = parsedVars.get(target.text)!;
            const arg = node.argumentExpression;
            if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
              const { line, character } = sourceFile.getLineAndCharacterOfPosition(
                arg.getStart(sourceFile)
              );
              usage.keys.push({
                key: arg.text,
                line: line + 1,
                column: character + 1,
                isOptional: Boolean(node.questionDotToken),
                accessType: 'element',
              });
            } else {
              usage.hasDynamicKeyAccess = true;
            }
          }
        }

        // 5. If parsed variable is passed into a call/return without key reads, mark unknown
        if (ts.isIdentifier(node) && parsedVars.has(node.text)) {
          const parent = node.parent;
          const isHandled =
            (ts.isPropertyAccessExpression(parent) && parent.expression === node) ||
            (ts.isElementAccessExpression(parent) && parent.expression === node) ||
            (ts.isVariableDeclaration(parent) &&
              (parent.name === node || this.unwrapExpression(parent.initializer!) === node));

          if (!isHandled) {
            const usage = parsedVars.get(node.text)!;
            if (ts.isCallExpression(parent) || ts.isReturnStatement(parent)) {
              usage.parseTargetUnknown = true;
            }
          }
        }

        ts.forEachChild(node, visit);
      };

      ts.forEachChild(scopeNode, visit);
    };

    scanScope(sourceFile, new Map(), new Map());
    return usages;
  }

  private unwrapExpression(expr: ts.Expression): ts.Expression {
    let current = expr;
    while (true) {
      if (ts.isParenthesizedExpression(current)) {
        current = current.expression;
      } else if (ts.isAsExpression(current) || ts.isTypeAssertionExpression(current)) {
        current = current.expression;
      } else if (ts.isNonNullExpression(current)) {
        current = current.expression;
      } else if (ts.isSatisfiesExpression(current)) {
        current = current.expression;
      } else {
        break;
      }
    }
    return current;
  }

  private isJsonParseCall(node: ts.Node): node is ts.CallExpression {
    if (!ts.isCallExpression(node)) return false;
    if (!ts.isPropertyAccessExpression(node.expression)) return false;
    const obj = node.expression.expression;
    const prop = node.expression.name;
    return ts.isIdentifier(obj) && obj.text === 'JSON' && prop.text === 'parse';
  }

  private extractFlagValueCall(
    expr: ts.Expression,
    sourceFile: ts.SourceFile
  ): RawFlagVar | null {
    const unwrapped = this.unwrapExpression(expr);

    // Handle fallback like flagsmith.getValue("x") || "{}" or ?? "{}"
    if (
      ts.isBinaryExpression(unwrapped) &&
      (unwrapped.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        unwrapped.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    ) {
      return this.extractFlagValueCall(unwrapped.left, sourceFile);
    }

    if (!ts.isCallExpression(unwrapped)) return null;

    let methodName: string | null = null;
    if (ts.isPropertyAccessExpression(unwrapped.expression)) {
      methodName = unwrapped.expression.name.text;
    } else if (ts.isIdentifier(unwrapped.expression)) {
      methodName = unwrapped.expression.text;
    }

    if (!methodName || !VALUE_METHOD_PATTERNS.has(methodName)) {
      return null;
    }

    if (unwrapped.arguments.length === 0) return null;
    const firstArg = unwrapped.arguments[0];

    if (ts.isStringLiteral(firstArg) || ts.isNoSubstitutionTemplateLiteral(firstArg)) {
      if (!firstArg.text) return null;
      return { flagName: firstArg.text, isDynamic: false };
    }

    return {
      flagName: `<dynamic:${firstArg.getText(sourceFile)}>`,
      isDynamic: true,
    };
  }

  private resolveJsonParseFlag(
    parseCall: ts.CallExpression,
    rawVars: Map<string, RawFlagVar>,
    sourceFile: ts.SourceFile
  ): RawFlagVar | null {
    if (parseCall.arguments.length === 0) return null;
    const arg = this.unwrapExpression(parseCall.arguments[0]);

    // Case 1: JSON.parse(flagsmith.getValue("x")) or with fallback
    const direct = this.extractFlagValueCall(arg, sourceFile);
    if (direct) return direct;

    // Case 2: JSON.parse(raw) or JSON.parse(raw || '{}')
    const checkVar = (expr: ts.Expression): RawFlagVar | null => {
      const u = this.unwrapExpression(expr);
      if (ts.isIdentifier(u) && rawVars.has(u.text)) {
        return rawVars.get(u.text)!;
      }
      if (
        ts.isBinaryExpression(u) &&
        (u.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
          u.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
      ) {
        return checkVar(u.left) || this.extractFlagValueCall(u.left, sourceFile);
      }
      return null;
    };

    return checkVar(arg);
  }

  private extractDestructuredKeys(
    pattern: ts.ObjectBindingPattern,
    usage: JsonShapeUsage,
    sourceFile: ts.SourceFile
  ): void {
    for (const element of pattern.elements) {
      if (element.dotDotDotToken) {
        usage.parseTargetUnknown = true;
        continue;
      }

      let keyName: string | null = null;
      if (element.propertyName) {
        if (ts.isIdentifier(element.propertyName) || ts.isStringLiteral(element.propertyName)) {
          keyName = element.propertyName.text;
        } else {
          usage.hasDynamicKeyAccess = true;
        }
      } else if (ts.isIdentifier(element.name)) {
        keyName = element.name.text;
      }

      if (keyName) {
        const { line, character } = sourceFile.getLineAndCharacterOfPosition(
          element.getStart(sourceFile)
        );
        usage.keys.push({
          key: keyName,
          line: line + 1,
          column: character + 1,
          isOptional: Boolean(element.initializer),
          accessType: 'destructuring',
        });
      }
    }
  }

  private extractDirectAccessFromParent(
    parseCall: ts.CallExpression,
    usage: JsonShapeUsage,
    sourceFile: ts.SourceFile
  ): void {
    let current: ts.Node = parseCall;
    while (
      current.parent &&
      (ts.isParenthesizedExpression(current.parent) ||
        ts.isAsExpression(current.parent) ||
        ts.isNonNullExpression(current.parent))
    ) {
      current = current.parent;
    }

    const parent = current.parent;
    if (!parent) return;

    if (ts.isPropertyAccessExpression(parent) && parent.expression === current) {
      const { line, character } = sourceFile.getLineAndCharacterOfPosition(
        parent.name.getStart(sourceFile)
      );
      usage.keys.push({
        key: parent.name.text,
        line: line + 1,
        column: character + 1,
        isOptional: Boolean(parent.questionDotToken),
        accessType: 'property',
      });
    } else if (ts.isElementAccessExpression(parent) && parent.expression === current) {
      const arg = parent.argumentExpression;
      if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
        const { line, character } = sourceFile.getLineAndCharacterOfPosition(
          arg.getStart(sourceFile)
        );
        usage.keys.push({
          key: arg.text,
          line: line + 1,
          column: character + 1,
          isOptional: Boolean(parent.questionDotToken),
          accessType: 'element',
        });
      } else {
        usage.hasDynamicKeyAccess = true;
      }
    }
  }
}
