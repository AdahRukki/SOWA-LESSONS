import test from 'node:test';
import assert from 'node:assert/strict';
import {MiB, DOCUMENT_BYTES, SAVE_REQUEST_MIB, PACKAGE_BYTES, WORKSPACE_IMPORT_BYTES, checkImportSize, checkServerImportSize} from '../server/importLimits.mjs';
test('server-side workspace import can accommodate the current large workspace while caps remain bounded',()=>{
 assert.equal(SAVE_REQUEST_MIB,64);
 assert.equal(PACKAGE_BYTES,12*MiB);
 assert.equal(DOCUMENT_BYTES,60*MiB);
 assert.equal(WORKSPACE_IMPORT_BYTES,80*MiB);
 assert.doesNotThrow(()=>checkServerImportSize('workspace',Math.ceil(73*MiB)));
 assert.throws(()=>checkServerImportSize('workspace',WORKSPACE_IMPORT_BYTES+1),/80 MiB/);
 assert.throws(()=>checkServerImportSize('curriculum',DOCUMENT_BYTES+1),/60 MiB/);
 assert.throws(()=>checkImportSize('workspace',DOCUMENT_BYTES+1),/60 MiB/);
});
