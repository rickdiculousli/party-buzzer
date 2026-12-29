import ts from 'typescript'
import { execFileSync } from 'node:child_process'
import { existsSync, globSync, lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

export type Violation = { rule: string; file: string; detail: string }

const BROWSER_GLOBALS = new Set([
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'navigator',
  'WebSocket',
  'AudioContext',
  'webkitAudioContext',
  'requestAnimationFrame',
  'setTimeout',
  'setInterval',
  'performance',
])

const MODE_IDS = new Set(['trivia', 'quizbowl', 'buzzer'])
const SERVER_CLOCK_FIELDS = new Set([
  'armedAt',
  'closesAt',
  'endsAt',
  'startsAt',
  'settledAt',
  'penaltyAt',
  'answerAt',
  'actBy',
  'phaseEnds',
  'spentAt',
  'nextLevelAt',
  'pausedAt',
])
const RETIRED_UI_COPY = /\b(finalist|kick)\b/i
const RULE_FRAMEWORK_FILES = [
  'server/items.ts',
  'server/duel.ts',
  'server/setlist.ts',
  'server/eligibility.ts',
  'shared/scoring.ts',
]

const ACTIVE_LINK_DOCS = [
  'AGENTS.md',
  'ARCHTECTURE.md',
  'README.md',
  'PRODUCT.md',
  'docs/design.md',
  'docs/adr/README.md',
  'docs/backlogs/README.md',
  'docs/question-styles/README.md',
  'extensions/README.md',
]

const PATH_CHECK_DOCS = ['AGENTS.md', 'ARCHTECTURE.md']
const SCRIPT_CHECK_DOCS = ['AGENTS.md', 'README.md', 'tools/README.md']

function parse(file: string, src: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    src,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
}

function lineOf(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1
}

function importSpecifiers(sf: ts.SourceFile): { spec: string; line: number; typeOnly: boolean }[] {
  const out: { spec: string; line: number; typeOnly: boolean }[] = []
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push({
        spec: node.moduleSpecifier.text,
        line: lineOf(sf, node.getStart(sf)),
        typeOnly: !!node.importClause?.isTypeOnly,
      })
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      out.push({
        spec: node.moduleSpecifier.text,
        line: lineOf(sf, node.getStart(sf)),
        typeOnly: node.isTypeOnly,
      })
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const first = node.arguments[0]
      if (first && ts.isStringLiteral(first)) {
        out.push({ spec: first.text, line: lineOf(sf, node.getStart(sf)), typeOnly: false })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

function isPropertyKeyOrParam(node: ts.Identifier): boolean {
  const parent = node.parent
  if (!parent) return false
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true
  if (ts.isPropertySignature(parent) && parent.name === node) return true
  if (ts.isPropertyDeclaration(parent) && parent.name === node) return true
  if (ts.isMethodDeclaration(parent) && parent.name === node) return true
  if (ts.isMethodSignature(parent) && parent.name === node) return true
  if (ts.isParameter(parent) && parent.name === node) return true
  if (ts.isBindingElement(parent) && (parent.propertyName === node || parent.name === node)) return true
  if (ts.isVariableDeclaration(parent) && parent.name === node) return true
  if (ts.isFunctionDeclaration(parent) && parent.name === node) return true
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) return true
  if (ts.isTypeReferenceNode(parent) || ts.isInterfaceDeclaration(parent) || ts.isTypeAliasDeclaration(parent)) return true
  return false
}

function isInsideTypeNode(node: ts.Node): boolean {
  let cur: ts.Node | undefined = node.parent
  while (cur) {
    if (ts.isTypeNode(cur) || ts.isInterfaceDeclaration(cur) || ts.isTypeAliasDeclaration(cur)) return true
    cur = cur.parent
  }
  return false
}

function collectBindingNames(name: ts.BindingName, out: Set<string>): void {
  if (ts.isIdentifier(name)) {
    out.add(name.text)
  } else {
    for (const el of name.elements) {
      if (ts.isBindingElement(el)) collectBindingNames(el.name, out)
    }
  }
}

function declaredInScope(node: ts.Node): Set<string> {
  const names = new Set<string>()
  const addFromStatements = (stmts: ts.NodeArray<ts.Statement>) => {
    for (const st of stmts) {
      if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) collectBindingNames(d.name, names)
      } else if (ts.isFunctionDeclaration(st) && st.name) {
        names.add(st.name.text)
      } else if (ts.isClassDeclaration(st) && st.name) {
        names.add(st.name.text)
      }
    }
  }
  if (ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node)) {
    addFromStatements(node.statements)
  } else if (ts.isCaseClause(node) || ts.isDefaultClause(node)) {
    addFromStatements(node.statements)
  }
  if (ts.isFunctionLike(node)) {
    for (const p of node.parameters) collectBindingNames(p.name, names)
  }
  if (ts.isCatchClause(node) && node.variableDeclaration) {
    collectBindingNames(node.variableDeclaration.name, names)
  }
  if ((ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) && node.initializer && ts.isVariableDeclarationList(node.initializer)) {
    for (const d of node.initializer.declarations) collectBindingNames(d.name, names)
  }
  return names
}

export function checkSharedPurity(file: string, src: string): Violation[] {
  const violations: Violation[] = []
  const sf = parse(file, src)

  for (const imp of importSpecifiers(sf)) {
    const isExtLoader = file === 'shared/extensions.ts' && imp.spec === '../server/extensions.ts'
    if (isExtLoader) continue
    if (
      imp.spec.startsWith('node:') ||
      imp.spec === 'preact' ||
      imp.spec.startsWith('preact/') ||
      imp.spec === 'three' ||
      imp.spec.startsWith('three/') ||
      imp.spec === 'ws' ||
      /(^|\/)(server|client|tools|scripts)\//.test(imp.spec)
    ) {
      violations.push({ rule: 'shared-purity', file, detail: `line ${imp.line}: forbidden import "${imp.spec}"` })
    }
  }

  const visit = (node: ts.Node, locals: Set<string>) => {
    const added = declaredInScope(node)
    const scope = added.size ? new Set([...locals, ...added]) : locals

    if (
      ts.isIdentifier(node) &&
      BROWSER_GLOBALS.has(node.text) &&
      !scope.has(node.text) &&
      !isPropertyKeyOrParam(node) &&
      !isInsideTypeNode(node)
    ) {
      violations.push({ rule: 'shared-purity', file, detail: `line ${lineOf(sf, node.getStart(sf))}: forbidden browser/timer global "${node.text}"` })
    }
    if (file === 'shared/wall.ts') {
      if (
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'Date' &&
        node.name.text === 'now'
      ) {
        violations.push({ rule: 'wall-purity', file, detail: `line ${lineOf(sf, node.getStart(sf))}: Date.now() forbidden in shared/wall.ts` })
      }
      if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && /^#[0-9a-f]{3,8}$/i.test(node.text)) {
        violations.push({ rule: 'wall-purity', file, detail: `line ${lineOf(sf, node.getStart(sf))}: CSS color "${node.text}" forbidden in shared/wall.ts` })
      }
    }
    ts.forEachChild(node, (child) => visit(child, scope))
  }
  visit(sf, new Set())
  return violations
}

export function checkClientBoundaries(file: string, src: string): Violation[] {
  const violations: Violation[] = []
  const sf = parse(file, src)
  const isDevHarness = /^client\/(anim|review)\//.test(file)

  if (!isDevHarness) {
    for (const imp of importSpecifiers(sf)) {
      if (/(^|\/)server\//.test(imp.spec)) {
        violations.push({ rule: 'client-no-server-import', file, detail: `line ${imp.line}: production client imports "${imp.spec}"` })
      }
    }
  }

  const visit = (node: ts.Node) => {
    if (!isDevHarness && file !== 'client/audio/engine.ts' && ts.isNewExpression(node)) {
      const expr = node.expression.getText(sf)
      if (expr === 'AudioContext' || expr === 'webkitAudioContext') {
        violations.push({ rule: 'single-audio-context', file, detail: `line ${lineOf(sf, node.getStart(sf))}: construct AudioContext only in client/audio/engine.ts unlock()` })
      }
    }

    if (file === 'client/css-tune.ts' && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'getComputedStyle') {
      const arg = node.arguments[0]?.getText(sf)
      if (arg === 'document.documentElement') {
        violations.push({ rule: 'scoped-audio-tunables', file, detail: `line ${lineOf(sf, node.getStart(sf))}: getComputedStyle must read scene scope, not bare document.documentElement` })
      }
    }

    if (!isDevHarness && /^client\/[^/]+\.tsx$/.test(file)) {
      if (ts.isStringLiteral(node) && MODE_IDS.has(node.text) && !isInsideTypeNode(node)) {
        const parent = node.parent
        const isComparison =
          ts.isBinaryExpression(parent) ||
          ts.isCaseClause(parent) ||
          (ts.isCallExpression(parent) && parent.arguments.includes(node))
        if (isComparison) {
          violations.push({ rule: 'mode-agnostic-ui', file, detail: `line ${lineOf(sf, node.getStart(sf))}: concrete mode branch on "${node.text}"` })
        }
      }
      if (ts.isJsxText(node) && node.getText(sf).includes('!')) {
        violations.push({ rule: 'ui-no-exclamation', file, detail: `line ${lineOf(sf, node.getStart(sf))}: exclamation mark in UI copy` })
      }
      if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && /[A-Za-z]!/.test(node.text)) {
        violations.push({ rule: 'ui-no-exclamation', file, detail: `line ${lineOf(sf, node.getStart(sf))}: exclamation mark in UI string ${JSON.stringify(node.text)}` })
      }
      if (ts.isJsxText(node)) {
        const text = node.getText(sf).trim()
        if (text === 'Live' || RETIRED_UI_COPY.test(text)) {
          violations.push({ rule: 'ui-canon-copy', file, detail: `line ${lineOf(sf, node.getStart(sf))}: retired UI wording "${text}"` })
        }
      }
    }

    if (!isDevHarness && ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind
      const isCompareOrDiff =
        op === ts.SyntaxKind.MinusToken ||
        op === ts.SyntaxKind.LessThanToken ||
        op === ts.SyntaxKind.LessThanEqualsToken ||
        op === ts.SyntaxKind.GreaterThanToken ||
        op === ts.SyntaxKind.GreaterThanEqualsToken
      if (isCompareOrDiff) {
        const left = node.left.getText(sf)
        const right = node.right.getText(sf)
        const hasDateNow = left.includes('Date.now()') || right.includes('Date.now()')
        const other = left.includes('Date.now()') ? right : left
        if (hasDateNow && [...SERVER_CLOCK_FIELDS].some((f) => new RegExp(`\\.${f}\\b`).test(other))) {
          violations.push({ rule: 'server-clock-sync', file, detail: `line ${lineOf(sf, node.getStart(sf))}: compare server timestamp via useSocket/useRoomClock, not Date.now()` })
        }
      }
    }

    if (!isDevHarness && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) {
      for (const m of node.text.matchAll(/https?:\/\/[^\s'"`)]+/gi)) {
        if (!/^https?:\/\/www\.w3\.org\/2000\/svg$/i.test(m[0])) {
          violations.push({ rule: 'local-assets-only', file, detail: `line ${lineOf(sf, node.getStart(sf))}: external URL "${m[0]}"` })
        }
      }
    }

    ts.forEachChild(node, visit)
  }
  visit(sf)
  return violations
}

export function checkLocalAssetsStatic(file: string, src: string): Violation[] {
  const violations: Violation[] = []
  const lines = src.split('\n')
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/https?:\/\/[^\s'"`)]+/gi)) {
      if (/^https?:\/\/www\.w3\.org\/2000\/svg$/i.test(m[0])) continue
      violations.push({ rule: 'local-assets-only', file, detail: `line ${i + 1}: external URL "${m[0]}"` })
    }
  })
  return violations
}

export function checkRuleFrameworkImports(file: string, src: string): Violation[] {
  const sf = parse(file, src)
  return importSpecifiers(sf)
    .filter((imp) => /(^|\/)(state|hub)\.ts$/.test(imp.spec))
    .map((imp) => ({ rule: 'rule-framework-direction', file, detail: `line ${imp.line}: framework module imports "${imp.spec}"` }))
}

export function checkDesignTokensParity(designSrc: string, tokensCss: string): Violation[] {
  const cssTokens = new Map([...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((m) => [m[1], m[2].trim()]))
  const violations: Violation[] = []
  for (const m of designSrc.matchAll(/\|\s*`(--[a-z0-9-]+)`\s*\|\s*`(#[0-9a-f]{6})`\s*\|/gi)) {
    const [, tok, hex] = m
    const actual = cssTokens.get(tok)
    if (!actual) {
      violations.push({ rule: 'design-token-parity', file: 'docs/design.md', detail: `${tok} is not declared in client/tokens.css` })
    } else if (actual.toLowerCase() !== hex.toLowerCase()) {
      violations.push({ rule: 'design-token-parity', file: 'docs/design.md', detail: `${tok} is ${hex} in docs/design.md but ${actual} in client/tokens.css` })
    }
  }
  return violations
}

export function checkMarkdownLinks(root: string, file: string, src: string): Violation[] {
  const violations: Violation[] = []
  const stripped = src.replace(/```[\s\S]*?```/g, '')
  const dir = dirname(join(root, file))
  for (const m of stripped.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)) {
    const raw = m[1]
    if (/^(?:https?:|mailto:|#)/i.test(raw)) continue
    const target = raw.split('#')[0]
    if (!target) continue
    const resolved = resolve(dir, target)
    if (!existsSync(resolved)) {
      violations.push({ rule: 'doc-links', file, detail: `broken link "${raw}"` })
    }
  }
  return violations
}

export function checkDocPaths(root: string, file: string, src: string): Violation[] {
  const violations: Violation[] = []
  const stripped = src.replace(/```[\s\S]*?```/g, '')
  for (const m of stripped.matchAll(/`((?:server|client|shared|tools|scripts|docs|\.agents|extensions)\/[A-Za-z0-9._/-]+\.(?:ts|tsx|css|html|md|json|sh))`/g)) {
    const p = m[1]
    if (p.includes('*') || p.includes('<') || p.includes('>') || p.includes('NNN') || p.includes('...')) continue
    if (!existsSync(join(root, p))) {
      violations.push({ rule: 'doc-paths', file, detail: `missing referenced path "${p}"` })
    }
  }
  return violations
}

export function checkDocScripts(file: string, src: string, scripts: Record<string, string>): Violation[] {
  const violations: Violation[] = []
  for (const m of src.matchAll(/\bnpm run ([a-z0-9:_-]+)/g)) {
    const name = m[1]
    if (name.endsWith('-')) continue
    if (!(name in scripts)) {
      violations.push({ rule: 'doc-scripts', file, detail: `unknown script "npm run ${name}"` })
    }
  }
  return violations
}

export function checkSkills(root: string): Violation[] {
  const violations: Violation[] = []
  const skillsDir = join(root, '.agents', 'skills')
  if (!existsSync(skillsDir)) return violations
  const names = readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
  for (const name of names) {
    const skillFile = join(skillsDir, name, 'SKILL.md')
    if (!existsSync(skillFile)) {
      violations.push({ rule: 'skill-structure', file: `.agents/skills/${name}`, detail: 'missing SKILL.md' })
      continue
    }
    const src = readFileSync(skillFile, 'utf8')
    const fm = /^---\n([\s\S]*?)\n---/.exec(src)
    if (!fm) {
      violations.push({ rule: 'skill-frontmatter', file: `.agents/skills/${name}/SKILL.md`, detail: 'missing YAML frontmatter' })
    } else {
      const nameMatch = /^name:\s*(.+)$/m.exec(fm[1])
      const descMatch = /^description:\s*(.+)$/m.exec(fm[1])
      const fmName = nameMatch?.[1].trim().replace(/^["']|["']$/g, '')
      const fmDesc = descMatch?.[1].trim().replace(/^["']|["']$/g, '') ?? ''
      if (fmName !== name) {
        violations.push({ rule: 'skill-frontmatter', file: `.agents/skills/${name}/SKILL.md`, detail: `frontmatter name "${fmName}" does not match folder "${name}"` })
      }
      if (!fmDesc || fmDesc.length > 1024 || /[<>]/.test(fmDesc)) {
        violations.push({ rule: 'skill-frontmatter', file: `.agents/skills/${name}/SKILL.md`, detail: 'description missing, > 1024 chars, or contains XML' })
      }
    }
    const claudeLink = join(root, '.claude', 'skills', name)
    if (!existsSync(claudeLink)) {
      violations.push({ rule: 'skill-symlink', file: `.claude/skills/${name}`, detail: 'missing symlink to .agents/skills' })
    }
  }

  const claudeDir = join(root, '.claude', 'skills')
  if (existsSync(claudeDir)) {
    for (const entry of readdirSync(claudeDir)) {
      if (!names.includes(entry)) {
        violations.push({ rule: 'skill-symlink', file: `.claude/skills/${entry}`, detail: 'dangling skill link without .agents/skills entry' })
      }
    }
  }
  return violations
}

export function checkAdrIndex(root: string): Violation[] {
  const violations: Violation[] = []
  const adrDir = join(root, 'docs', 'adr')
  const readmePath = join(adrDir, 'README.md')
  if (!existsSync(readmePath)) return violations
  const readme = readFileSync(readmePath, 'utf8')
  const files = readdirSync(adrDir).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort()
  for (const f of files) {
    if (!readme.includes(`(${f})`)) {
      violations.push({ rule: 'adr-index', file: `docs/adr/${f}`, detail: 'ADR is not listed in docs/adr/README.md' })
    }
  }
  return violations
}

export function checkClaudeSymlink(root: string): Violation[] {
  const p = join(root, 'CLAUDE.md')
  if (!existsSync(p)) return []
  const stat = lstatSync(p)
  if (!stat.isSymbolicLink() || readlinkSync(p) !== 'AGENTS.md') {
    return [{ rule: 'claude-md-symlink', file: 'CLAUDE.md', detail: 'CLAUDE.md must be a symlink to AGENTS.md (not a separate file)' }]
  }
  return []
}

export function privateExtensionGames(root: string): string[] {
  const extDir = join(root, 'extensions')
  if (!existsSync(extDir)) return []
  const ids: string[] = []
  for (const repo of readdirSync(extDir, { withFileTypes: true })) {
    if (!repo.isDirectory()) continue
    const repoPath = join(extDir, repo.name)
    for (const game of readdirSync(repoPath, { withFileTypes: true })) {
      if (game.isDirectory() && existsSync(join(repoPath, game.name, 'game.ts'))) {
        ids.push(game.name)
      }
    }
  }
  return [...new Set(ids)].sort()
}

export function checkPrivateExtensionLeaks(root: string): Violation[] {
  const ids = privateExtensionGames(root)
  if (ids.length === 0) return []
  const violations: Violation[] = []
  const pattern = new RegExp(`\\b(${ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'i')

  let branch = ''
  try {
    branch = execFileSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {}
  const branchHit = pattern.exec(branch)
  if (branchHit) {
    violations.push({ rule: 'private-extension-leak', file: '.git/HEAD', detail: `branch "${branch}" names private extension game "${branchHit[1]}"` })
  }

  let tracked: string[] = []
  try {
    tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n')
      .filter((f) => f && /\.(?:ts|tsx|js|css|html|md|json|toml|sh|txt)$/.test(f) && !f.startsWith('extensions/'))
  } catch {
    return violations
  }

  for (const file of tracked) {
    const full = join(root, file)
    if (!existsSync(full)) continue
    const src = readFileSync(full, 'utf8')
    const hit = pattern.exec(src)
    if (hit) {
      violations.push({ rule: 'private-extension-leak', file, detail: `mentions private extension game "${hit[1]}"` })
    }
  }
  return violations
}

export function checkNoModuleMaterialSingletons(file: string, src: string): Violation[] {
  const violations: Violation[] = []
  const sf = parse(file, src)
  const isImmediateFn = (node: ts.Node): boolean => {
    const parent = node.parent
    if (!parent) return false
    if (ts.isCallExpression(parent)) {
      if (parent.expression === node) return true
      if (ts.isPropertyAccessExpression(parent.expression) && /^(?:map|flatMap|from|reduce)$/.test(parent.expression.name.text)) {
        return true
      }
    }
    if (ts.isParenthesizedExpression(parent) && parent.parent && ts.isCallExpression(parent.parent) && parent.parent.expression === parent) {
      return true
    }
    return false
  }
  const scanExpr = (node: ts.Node) => {
    if (ts.isClassLike(node)) return
    if (ts.isFunctionLike(node) && !isImmediateFn(node)) return
    if (ts.isNewExpression(node)) {
      const name = node.expression.getText(sf)
      if (/^(?:THREE\.)?[A-Z]\w*(?:Material|Geometry)$/.test(name)) {
        violations.push({
          rule: 'no-module-material-singleton',
          file,
          detail: `line ${lineOf(sf, node.getStart(sf))}: module-level "${name}" is disposed on unmount and breaks the next match; create per stage`,
        })
      }
    }
    ts.forEachChild(node, scanExpr)
  }
  for (const st of sf.statements) {
    if (ts.isVariableStatement(st)) {
      for (const decl of st.declarationList.declarations) {
        if (decl.initializer) scanExpr(decl.initializer)
      }
    }
  }
  return violations
}

export function checkRepo(root = process.cwd()): Violation[] {
  const violations: Violation[] = []

  for (const file of globSync('shared/**/*.ts', { cwd: root }).sort()) {
    if (file.endsWith('.test.ts')) continue
    violations.push(...checkSharedPurity(file, readFileSync(join(root, file), 'utf8')))
  }

  for (const file of globSync('client/**/*.{ts,tsx}', { cwd: root }).sort()) {
    if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
    const src = readFileSync(join(root, file), 'utf8')
    violations.push(...checkClientBoundaries(file, src))
    if (!/^client\/(anim|review)\//.test(file)) {
      violations.push(...checkNoModuleMaterialSingletons(file, src))
    }
  }

  for (const file of globSync('extensions/*/*/client/**/*.{ts,tsx}', { cwd: root }).sort()) {
    if (file.endsWith('.test.ts') || file.endsWith('.test.tsx') || /\/lab\//.test(file)) continue
    violations.push(...checkNoModuleMaterialSingletons(file, readFileSync(join(root, file), 'utf8')))
  }

  for (const file of globSync('client/*.{css,html}', { cwd: root }).sort()) {
    if (file === 'client/review.html' || file === 'client/anim.html') continue
    violations.push(...checkLocalAssetsStatic(file, readFileSync(join(root, file), 'utf8')))
  }

  for (const file of RULE_FRAMEWORK_FILES) {
    const full = join(root, file)
    if (existsSync(full)) violations.push(...checkRuleFrameworkImports(file, readFileSync(full, 'utf8')))
  }

  const designPath = join(root, 'docs', 'design.md')
  const tokensPath = join(root, 'client', 'tokens.css')
  if (existsSync(designPath) && existsSync(tokensPath)) {
    violations.push(...checkDesignTokensParity(readFileSync(designPath, 'utf8'), readFileSync(tokensPath, 'utf8')))
  }

  const skillDocs = globSync('.agents/skills/**/*.md', { cwd: root }).sort()
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }

  for (const file of [...ACTIVE_LINK_DOCS, ...skillDocs]) {
    const full = join(root, file)
    if (existsSync(full)) violations.push(...checkMarkdownLinks(root, file, readFileSync(full, 'utf8')))
  }

  for (const file of [...PATH_CHECK_DOCS, ...skillDocs]) {
    const full = join(root, file)
    if (existsSync(full)) violations.push(...checkDocPaths(root, file, readFileSync(full, 'utf8')))
  }

  for (const file of [...SCRIPT_CHECK_DOCS, ...skillDocs]) {
    const full = join(root, file)
    if (existsSync(full)) violations.push(...checkDocScripts(file, readFileSync(full, 'utf8'), pkg.scripts))
  }

  violations.push(...checkSkills(root))
  violations.push(...checkAdrIndex(root))
  violations.push(...checkClaudeSymlink(root))
  violations.push(...checkPrivateExtensionLeaks(root))

  return violations
}

if (import.meta.main) {
  const violations = checkRepo()
  for (const v of violations) console.error(`[${v.rule}] ${v.file}: ${v.detail}`)
  if (violations.length) process.exit(1)
  console.log('boundaries: ok (0 violations)')
}
