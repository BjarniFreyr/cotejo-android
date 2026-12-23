// Every test file at once, each with its own browser: one after the other they would take three times as long.
import { existsSync, readdirSync } from 'node:fs';

const runs = readdirSync(import.meta.dir).filter((f) => f.endsWith('.test.ts')).map((f): [string, string[]] => [f, ['bun', 'test', `./tests/${f}`]]);
// What makes the packages, and takes them to Koofr, runs with the Python of Stacks, where it is.
const stacks = `${process.env.STACKS_DIR ?? `${import.meta.dir}/../../stacks-referee`}/backend`;
if (existsSync(stacks)) for (const f of ['pack/test_bundle.py', 'pack/test_koofr.py', 'pack/test_send.py']) runs.push([f, ['uv', 'run', '--frozen', '--project', stacks, 'python', f]]);
else console.log('Without Stacks here, the test of the packages was left out.');
const codes = await Promise.all(runs.map(async ([f, command]) => {
  const child = Bun.spawn(command, { cwd: `${import.meta.dir}/..`, stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  console.log(`${f}\n${err}${out}`);
  return code;
}));
process.exit(codes.some(Boolean) ? 1 : 0);
