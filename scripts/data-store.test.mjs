import test from 'node:test';
import assert from 'node:assert/strict';
import {dataStoreFingerprint} from '../lib/data-store.js';

test('data-store identity survives credentials and pooling changes',()=>{
 const before=dataStoreFingerprint('postgresql://old:password@ep-example-pooler.neon.tech/clinic?sslmode=require');
 assert.equal(before,dataStoreFingerprint('postgresql://new:rotated@ep-example.neon.tech:5432/clinic'));
 assert.match(before,/^[a-f0-9]{64}$/);
});

test('a different branch or database never passes a preservation identity check',()=>{
 const before=dataStoreFingerprint('postgresql://user:password@ep-example.neon.tech/clinic');
 assert.notEqual(before,dataStoreFingerprint('postgresql://user:password@ep-other.neon.tech/clinic'));
 assert.notEqual(before,dataStoreFingerprint('postgresql://user:password@ep-example.neon.tech/old-clinic'));
});
