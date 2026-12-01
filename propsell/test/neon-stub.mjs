// Substituto de @neondatabase/serverless para testes locais: executa as consultas num Postgres local via psql.
import { spawnSync } from 'node:child_process';

const CONN = process.env.TEST_PG || '-h /tmp -p 54329 -U postgres -d propsell_test';
const lit = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (Array.isArray(v)) return v.length ? `ARRAY[${v.map(lit).join(',')}]::text[]` : 'ARRAY[]::text[]';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v === 'object') return `'${JSON.stringify(v).replace(/'/g, "''")}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
};
const bind = (text, params = []) => text.replace(/\$(\d+)/g, (_, n) => lit(params[Number(n) - 1]));
const wrap = (sql) => /^\s*(select|with)\b/i.test(sql) ? `select row_to_json(t) from (${sql}) t`
  : /\breturning\b/i.test(sql) ? `with x as (${sql}) select row_to_json(x) from x` : sql;

function psql(script) {
  const r = spawnSync('psql', [...CONN.split(' '), '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1'], { input: script, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error((r.stderr || 'psql falhou').trim());
  return r.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
}

export function neon() {
  const sql = (text, params) => ({ text, params });          // forma comum: consulta por executar (usada dentro de transaction)
  sql.query = async (text, params) => psql(wrap(bind(text, params)) + ';\n');
  sql.transaction = async (items) => {
    psql('begin;\n' + items.map((i) => bind(i.text, i.params) + ';').join('\n') + '\ncommit;\n');
    return [];
  };
  return sql;
}
