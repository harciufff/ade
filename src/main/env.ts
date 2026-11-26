import { homedir } from 'node:os'
import { basename } from 'node:path'
import type { SpawnSpec } from '../shared/types'

/** Shell locale: login shell per avere il PATH anche se l'app parte da Finder. */
export function localShellSpec(): SpawnSpec {
  const program = process.env.SHELL || '/bin/zsh'
  const name = basename(program).replace(/^-/, '')
  return {
    program,
    args: ['-l'],
    cwd: homedir(),
    title: `${name} ~`,
    kind: 'local'
  }
}
