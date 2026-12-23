// Every test file at once, each with its own browser: one after the other they would take three times as long.
import { readdirSync } from 'node:fs';

const files = readdirSync(import.meta.dir).filter((f) => f.endsWith('.test.ts'));
const codes = await Promise.all(files.map(async (f) => {
  const child = Bun.spawn(['bun', 'test', `./tests/${f}`], { cwd: `${import.meta.dir}/..`, stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  console.log(`${f}\n${err}${out}`);
  return code;
}));
process.exit(codes.some(Boolean) ? 1 : 0);
