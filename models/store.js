const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');

const dbPath = process.env.DATA_PATH || path.join(__dirname, '..', 'data', 'store.json');
const empty = () => ({ leads: [], customers: [], campaigns: [], analytics: [], audit: [] });
const connectionString = process.env.DATABASE_URL;
let pool;
let initialization;

function fileRead() {
  if (!fs.existsSync(dbPath)) fileWrite(empty());
  return { ...empty(), ...JSON.parse(fs.readFileSync(dbPath, 'utf8')) };
}

function fileWrite(state) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const temporary = `${dbPath}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(state, null, 2));
  fs.renameSync(temporary, dbPath);
}

function ready() {
  if (!connectionString) return Promise.resolve();
  if (!pool) {
    pool = new Pool({ connectionString, max: 4, connectionTimeoutMillis: 8000, query_timeout: 10000 });
    pool.on('error', () => console.error('An idle PostgreSQL connection was lost'));
  }
  if (!initialization) {
    initialization = (async () => {
      await pool.query('CREATE TABLE IF NOT EXISTS courier_state (id smallint PRIMARY KEY CHECK (id = 1), payload jsonb NOT NULL)');
      await pool.query('INSERT INTO courier_state (id, payload) VALUES (1, $1) ON CONFLICT DO NOTHING', [empty()]);
    })().catch(error => {
      initialization = undefined;
      throw error;
    });
  }
  return initialization;
}

async function read() {
  if (!connectionString) return fileRead();
  await ready();
  const { rows } = await pool.query('SELECT payload FROM courier_state WHERE id = 1');
  return { ...empty(), ...rows[0].payload };
}

async function mutate(change) {
  if (!connectionString) {
    const state = fileRead();
    const result = change(state);
    fileWrite(state);
    return result;
  }
  await ready();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Preserve the existing document format and serialize concurrent updates.
    const { rows } = await client.query('SELECT payload FROM courier_state WHERE id = 1 FOR UPDATE');
    const state = { ...empty(), ...rows[0].payload };
    const result = change(state);
    await client.query('UPDATE courier_state SET payload = $1 WHERE id = 1', [state]);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function id(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function add(collection, record) {
  return mutate(state => {
    state[collection].unshift(record);
    if (collection === 'analytics') state.analytics = state.analytics.slice(0, 5000);
    return record;
  });
}

function audit(action, details = {}) {
  return add('audit', { id: id('audit'), action, details, at: new Date().toISOString() });
}

module.exports = { read, add, mutate, id, audit, ready, usesPostgres: Boolean(connectionString) };
