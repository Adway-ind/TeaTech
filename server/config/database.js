import mysql from 'mysql2/promise';
import { Sequelize } from 'sequelize';
import { env } from './env.js';

export const sequelize = new Sequelize(env.db.name, env.db.user, env.db.password, {
  host: env.db.host,
  port: env.db.port,
  dialect: 'mysql',
  logging: false,
  timezone: env.db.timezone,
  define: { underscored: true },
  pool: { max: 10, min: 0, idle: 10000 },
});

/** Creates the database on first run so the user only has to start the server. */
export async function ensureDatabase() {
  const conn = await mysql.createConnection({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
  });
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${env.db.name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );
  await conn.end();
}

export async function connectDatabase() {
  await ensureDatabase();
  await sequelize.authenticate();
  await sequelize.sync();
  await addMissingColumns();
}

/**
 * sync() creates new tables but never changes existing ones, so columns added
 * after the first install are added here (safe to run on every start).
 */
async function addMissingColumns() {
  const qi = sequelize.getQueryInterface();
  for (const model of Object.values(sequelize.models)) {
    const table = model.getTableName();
    const existing = await qi.describeTable(table);
    for (const attr of Object.values(model.getAttributes())) {
      if (existing[attr.field]) {
        // ENUM gained new values (e.g. a new staff role): widen the column.
        const values = attr.type?.values;
        const current = String(existing[attr.field].type || '');
        if (attr.type?.key === 'ENUM' && values?.some((v) => !current.includes(`'${v}'`))) {
          await qi.changeColumn(table, attr.field, { type: attr.type, allowNull: attr.allowNull, defaultValue: attr.defaultValue });
          console.log(`[database] updated choices for ${table}.${attr.field}`);
        }
        continue;
      }
      const { type, allowNull, defaultValue } = attr;
      try {
        await qi.addColumn(table, attr.field, { type, allowNull, defaultValue });
        console.log(`[database] added column ${table}.${attr.field}`);
      } catch (err) {
        // Another copy of the server added it at the same moment - that's fine.
        if (err?.original?.code !== 'ER_DUP_FIELDNAME') throw err;
      }
    }
  }
}

export function explainDbError(err) {
  if (err?.code === 'ER_ACCESS_DENIED_ERROR' || err?.original?.code === 'ER_ACCESS_DENIED_ERROR') {
    return 'MySQL rejected the username/password. Check DB_USER and DB_PASSWORD in server/.env (use the same login as MySQL Workbench).';
  }
  if (err?.code === 'ECONNREFUSED' || err?.original?.code === 'ECONNREFUSED') {
    return `Could not reach MySQL at ${env.db.host}:${env.db.port}. Make sure the MySQL80 service is running.`;
  }
  return err?.message || String(err);
}
