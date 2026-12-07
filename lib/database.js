import pg from 'pg';
/** Prototype only. Inject a pg-compatible pool; never reads credentials. */
function createSqlAdapter(pool,clientInTransaction=null) {
  const owned = new WeakSet();
  function query(text, values = []) {
    if (typeof text !== 'string' || !Array.isArray(values)) throw new TypeError('Invalid query');
    let result;
    const q = { text, values, then(resolve, reject) {
      result ??= Promise.resolve().then(() => (clientInTransaction||pool).query(text, values)).then(r => r.rows);
      return result.then(resolve, reject);
    }};
    owned.add(q);
    return q;
  }
  function sql(strings, ...values) {
    if (!Array.isArray(strings) || !strings.raw) throw new TypeError('Use a SQL template or query()');
    return query(strings.reduce((text, part, i) => text + (i ? '$' + i : '') + part, ''), values);
  }
  sql.query = query;
  sql.transaction = async (queries, options = {}) => {
    if (!Array.isArray(queries) || queries.some(q => !owned.has(q))) throw new TypeError('Foreign query');
    const levels = {ReadCommitted:'READ COMMITTED', RepeatableRead:'REPEATABLE READ', Serializable:'SERIALIZABLE'};
    if (options.isolationLevel && !levels[options.isolationLevel]) throw new TypeError('Invalid isolation level');
    if (options.readOnly !== undefined && typeof options.readOnly !== 'boolean') throw new TypeError('Invalid readOnly');
    if (Object.keys(options).some(k => !['isolationLevel','readOnly'].includes(k))) throw new TypeError('Unsupported option');
    if(clientInTransaction){
      const rows=[];
      for(const q of queries)rows.push((await clientInTransaction.query(q.text,q.values)).rows);
      return rows;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN' + (options.isolationLevel ? ' ISOLATION LEVEL '+levels[options.isolationLevel] : '') + (options.readOnly ? ' READ ONLY' : ''));
      const rows=[];
      for(const q of queries) rows.push((await client.query(q.text,q.values)).rows);
      await client.query('COMMIT');
      return rows;
    } catch(error) {
      try { await client.query('ROLLBACK'); } catch { /* Preserve original error. */ }
      throw error;
    } finally { client.release(); }
  };
  if(!clientInTransaction)sql.serializable=async work=>{
    const client=await pool.connect();
    try{
      await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
      const result=await work(createSqlAdapter(pool,client));
      await client.query('COMMIT');
      return result;
    }catch(error){
      try{await client.query('ROLLBACK');}catch{/* Preserve original error. */}
      throw error;
    }finally{client.release();}
  };
  return sql;
}

const CA="-----BEGIN CERTIFICATE-----\nMIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL\nBQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l\ndyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh\nc2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow\nazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD\nYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug\nUm9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW\nQyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q\nDmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2\nGtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi\ncvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4\nO4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt\nNaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX\nuXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt\naUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU\ntVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b\nVW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6\njB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx\nCea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2\nCMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P\no/bKiIz+Fq8=\n-----END CERTIFICATE-----\n";
const cache=new Map();
export function database(connectionString){if(cache.has(connectionString))return cache.get(connectionString);const url=new URL(connectionString);if(!url.hostname.endsWith('.supabase.co')&&!url.hostname.endsWith('.pooler.supabase.com'))throw Error('Expected Supabase database');for(const key of ['sslmode','sslcert','sslkey','sslrootcert'])url.searchParams.delete(key);const pool=new pg.Pool({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:CA},max:3,idleTimeoutMillis:10000,connectionTimeoutMillis:15000,allowExitOnIdle:true});const sql=createSqlAdapter(pool);cache.set(connectionString,sql);return sql;}
