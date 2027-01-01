/**
 * デプロイ前に D1 データベースを用意し、そのIDを wrangler.jsonc に書き込む。
 * 同名のデータベースがあればそれを使い、なければ作成する。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const NAME = 'futsal-league';
const CONFIG = new URL('../wrangler.jsonc', import.meta.url);
const PLACEHOLDER = '00000000-0000-0000-0000-000000000000';

const config = readFileSync(CONFIG, 'utf8');
if (!config.includes(PLACEHOLDER)) {
  console.log('database_id は設定済みです。');
  process.exit(0);
}
const wrangler = (...args) =>
  execFileSync('npx', ['wrangler', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const find = () => {
  const out = wrangler('d1', 'list', '--json');
  return JSON.parse(out.slice(out.indexOf('['))).find((db) => db.name === NAME)?.uuid;
};

let id = find();
if (!id) {
  wrangler('d1', 'create', NAME, '--location', 'apac');
  id = find();
}
if (!id) throw new Error(`D1 データベース ${NAME} を用意できませんでした。`);
writeFileSync(CONFIG, config.replace(PLACEHOLDER, id));
console.log(`D1 データベース ${NAME} を使用します。`);
