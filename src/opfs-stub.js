// Replaces the OPFS snippet of @relate/relate-wasm. Retool runs custom code in
// a sandboxed iframe without `allow-same-origin`: there is no persistent
// origin, so OPFS, IndexedDB and localStorage are all unavailable. Only the
// in-memory database (`new RelateDb()`) is supported in this build.
const unsupported = () => {
  throw new Error(
    'relate-retool: opfs:// storage is not available inside Retool (sandboxed iframe with no origin). ' +
    'Use the in-memory database (createRelate()) and load/save data through Retool queries instead.',
  );
};

export const OPFS_SLOT_COUNT = 64;
export async function prepareOpfs() { unsupported(); }
export const slotSize = unsupported;
export const slotTruncate = unsupported;
export const slotFlush = unsupported;
export const slotClose = () => {};
export const slotRead = unsupported;
export const slotWrite = unsupported;
