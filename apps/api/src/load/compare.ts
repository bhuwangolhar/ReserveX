import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { insertIntoReadme, formatComparison, parseReport } from './comparison';

/**
 * Writes the before/after table into the README from three reports of `npm run load`, so that no
 * figure in it is ever typed by hand.
 */
const root = path.resolve(import.meta.dirname, '../../../..');

async function report(name: string) {
  const file = path.join(root, 'docs/load-tests', `${name}.md`);
  return parseReport(
    await readFile(file, 'utf8').catch(() => {
      throw new Error(`docs/load-tests/${name}.md is missing. Run that load test first.`);
    }),
  );
}

const comparison = formatComparison({
  before: await report('baseline'),
  after: await report('after'),
  biggerPool: await report('pool10-hot-show'),
});
const readme = path.join(root, 'README.md');
await writeFile(readme, insertIntoReadme(await readFile(readme, 'utf8'), comparison));
process.stdout.write(`${comparison}\n\nWritten to README.md\n`);
