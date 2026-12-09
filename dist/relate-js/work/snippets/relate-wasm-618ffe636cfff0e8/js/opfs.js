const no = () => { throw new Error('opfs:// is not available in this build; use the in-memory database'); };
export const OPFS_SLOT_COUNT = 64;
export async function prepareOpfs() { no(); }
export const slotSize = no, slotTruncate = no, slotFlush = no, slotRead = no, slotWrite = no;
export const slotClose = () => {};
