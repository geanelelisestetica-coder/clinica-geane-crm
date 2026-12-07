import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const files=readdirSync('scripts').filter(name=>name.endsWith('.test.mjs')).sort().map(name=>'scripts/'+name);
const env={...process.env,GEANE_DB_TESTS:'0',GEANE_OPERATIONS_INTEGRATION:'0'};
for(const key of ['DATABASE_URL','BACKUP_ENCRYPTION_KEY','BLOB_READ_WRITE_TOKEN','GEMINI_API_KEY','GOOGLE_GENERATIVE_AI_API_KEY','CRON_SECRET']) delete env[key];
const result=spawnSync(process.execPath,['--test',...files],{stdio:'inherit',env});
process.exitCode=result.status??1;
