/** Supplemental executable adapter tests, not a Vite/React build.
 * Loads the actual TS sources; only Vite's import.meta.env is substituted.
 * Prefers the pinned local TypeScript. Global fallback is printed explicitly.
 */
const fs = require('node:fs')
const path = require('node:path')
const child = require('node:child_process')
const root = path.resolve(__dirname, '..')
if (require.main === module) {
  const result = child.spawnSync(process.execPath, ['--require', __filename, '--test', path.join(root, 'frontend/tests/recommendation-adapters.test.cjs')], {stdio: 'inherit'})
  process.exitCode = result.status ?? 1
} else {
  let compiler
  try { compiler = require.resolve('typescript', {paths: [path.join(root, 'frontend')]}) }
  catch { compiler = path.join(child.execFileSync('npm', ['root', '-g'], {encoding: 'utf8'}).trim(), 'typescript') }
  const ts = require(compiler)
  console.log(`Adapter transpiler: TypeScript ${ts.version}; not a full application typecheck`)
  globalThis.__ALCOR_TEST_ENV__ = {VITE_CANDIDATE_STATE_ENABLED: 'true', VITE_ANILIST_USE_APPROVED: 'false'}
  require.extensions['.ts'] = (module, file) => {
    const result = ts.transpileModule(fs.readFileSync(file, 'utf8').replaceAll('import.meta.env', 'globalThis.__ALCOR_TEST_ENV__'), {
      fileName: file, reportDiagnostics: true,
      compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true},
    })
    const errors = (result.diagnostics ?? []).filter(item => item.category === ts.DiagnosticCategory.Error)
    if (errors.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(errors, {getCurrentDirectory: () => root, getCanonicalFileName: f => f, getNewLine: () => '\n'}))
    module._compile(result.outputText, file)
  }
}
