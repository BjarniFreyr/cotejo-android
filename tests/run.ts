// Some test files at once, each with its own browser: one after the other they would take three times as long, and all of them together wait for each other until they give up.
import { existsSync, readdirSync } from 'node:fs';

const runs = readdirSync(import.meta.dir).filter((f) => f.endsWith('.test.ts')).map((f): [string, string[]] => [f, ['bun', 'test', `./tests/${f}`]]);
// What makes the packages, and takes them to Koofr, runs with the Python of Stacks, where it is.
const stacks = `${process.env.STACKS_DIR ?? `${import.meta.dir}/../../stacks-referee`}/backend`;
if (existsSync(stacks)) for (const f of ['pack/test_bundle.py', 'pack/test_koofr.py', 'pack/test_looks.py', 'pack/test_pictures.py', 'pack/test_send.py']) runs.push([f, ['uv', 'run', '--frozen', '--project', stacks, 'python', f]]);
else console.log('Without Stacks here, the test of the packages was left out.');
const AT_ONCE = 4;
const codes: number[] = [];
async function run([f, command]: [string, string[]]) {
  const child = Bun.spawn(command, { cwd: `${import.meta.dir}/..`, stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  console.log(`${f}\n${err}${out}`);
  codes.push(code);
}
await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let next = runs.shift(); next; next = runs.shift()) await run(next); }));
process.exit(codes.some(Boolean) ? 1 : 0);
