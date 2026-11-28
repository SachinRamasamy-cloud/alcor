/** Offline-friendly core checks; no replacement of application dependencies. */
import {mkdtempSync, rmSync, existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const output=mkdtempSync(join(tmpdir(),'alcor-core-'))
const local=join(root,'frontend/node_modules/typescript/bin/tsc')
const compiler=existsSync(local)?[process.execPath,local]:['tsc']
try {
  console.log('Compiler:',compiler.join(' '))
  const compile=spawnSync(compiler[0],[...compiler.slice(1),'--target','ES2022','--module','commonjs','--strict','--skipLibCheck','--lib','ES2022,DOM,DOM.Iterable','--outDir',output,join(root,'frontend/src/core/recommendations/index.ts')],{stdio:'inherit'})
  if(compile.status!==0) process.exitCode=compile.status??1
  else {
    const test=spawnSync(process.execPath,['--test',join(root,'frontend/tests/recommendation-core.test.cjs')],{stdio:'inherit',env:{...process.env,ALCOR_CORE_BUILD:output}})
    process.exitCode=test.status??1
  }
} finally {rmSync(output,{recursive:true,force:true})}
