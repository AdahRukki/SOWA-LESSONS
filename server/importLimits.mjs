// HTTP bodies and stored documents have different budgets. Normal edits only send
// the changed weeks. Leave room for the JSON envelope on a full document save.
export const MiB = 1024 * 1024;
export const SAVE_REQUEST_MIB = 64;
export const PACKAGE_BYTES = 12 * MiB;
export const DOCUMENT_BYTES = (SAVE_REQUEST_MIB - 4) * MiB;
export const jsonBytes = value => Buffer.byteLength(JSON.stringify(value));

export function checkImportSize(key, bytes, cap = DOCUMENT_BYTES) {
  if (bytes > cap) {
    const size = (bytes / MiB).toFixed(2);
    throw Object.assign(new Error(
      'Projected ' + key + ' is ' + size + ' MiB. Import limit is ' + cap / MiB + ' MiB. No changes saved.'
    ), {status: 409});
  }
}

// Large existing workspaces are loaded through catalogue/project endpoints and
// saved with small patches. Only the authenticated server-side package import
// gets the larger stored-workspace budget; HTTP body limits remain unchanged.
export const WORKSPACE_IMPORT_BYTES = 80 * MiB;
export function checkServerImportSize(key, bytes) {
  checkImportSize(key, bytes, key === 'workspace' ? WORKSPACE_IMPORT_BYTES : DOCUMENT_BYTES);
}
