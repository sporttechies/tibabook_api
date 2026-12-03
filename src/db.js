require('dotenv').config();
const { Pool } = require('pg');
// Supabase requires SSL. Set DATABASE_SSL=false only for a local Postgres.
module.exports = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
});
