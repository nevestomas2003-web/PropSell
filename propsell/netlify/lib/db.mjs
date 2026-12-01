import { neon } from '@neondatabase/serverless';

let _sql;
const get = () => (_sql ||= neon(process.env.DATABASE_URL));

// Uma consulta: devolve as linhas.
export const q = (text, params = []) => get().query(text, params);
// Várias consultas numa transação (forma em lista, documentada pelo driver). Na v1 do driver, sql(texto, params) já não é permitido: usa-se sql.query.
// build recebe t(text, params) e devolve a lista de consultas.
export const tx = (build) => {
  const sql = get();
  return sql.transaction(build((text, params = []) => sql.query(text, params)));
};
