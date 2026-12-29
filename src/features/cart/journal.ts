// Which cart is the newest one, for the tab that has just been given the cart lock. Safari copies localStorage
// between tabs a moment after it hands over a lock, so that tab can still read the cart from before the other tab's
// write, and saving on top of it loses a line (measured 29/12: 90 of 1006 two-tab adds). IndexedDB is the same for
// every tab, so each write also notes there what it replaced.
export type CartJournal = {
	/** The last cart saved. */
	last: string;
	/** Carts replaced lately, oldest first ("" = no cart yet). */
	replaced: string[];
	at: number;
};
const KEEP = 10;
// The copy lags by milliseconds. Past this, a cart that differs from the journal was put there on purpose.
const RECENT_MS = 5000;
// IndexedDB must never hold up the cart: without an answer the cart is saved as if there were no journal.
const WAIT_MS = 300;

/** The cart to change: what this tab reads, unless the journal shows another tab has just replaced it. */
export function newestCart(
	raw: string,
	journal: CartJournal | undefined,
	now: number,
): string {
	if (!journal || raw === journal.last) return raw;
	const age = now - journal.at;
	return age >= 0 && age < RECENT_MS && journal.replaced.includes(raw)
		? journal.last
		: raw;
}
export function noteWrite(
	before: string,
	after: string,
	journal: CartJournal | undefined,
	now: number,
): CartJournal {
	return {
		last: after,
		replaced: [...(journal?.replaced ?? []), before].slice(-KEEP),
		at: now,
	};
}

const STORE = "journal",
	ID = "cart";
function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open("elimaz-cart", 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}
async function run<T>(
	mode: IDBTransactionMode,
	ask: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
	const db = await open();
	try {
		return await new Promise<T>((resolve, reject) => {
			const tx = db.transaction(STORE, mode);
			const request = ask(tx.objectStore(STORE));
			tx.oncomplete = () => resolve(request.result);
			tx.onerror = () => reject(tx.error);
			tx.onabort = () => reject(tx.error);
		});
	} finally {
		// An open connection can keep the page out of the back/forward cache.
		db.close();
	}
}
async function orNothing<T>(work: () => Promise<T>): Promise<T | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			work(),
			new Promise<undefined>((resolve) => {
				timer = setTimeout(() => resolve(undefined), WAIT_MS);
			}),
		]);
	} catch {
		return undefined;
	} finally {
		clearTimeout(timer);
	}
}
export const readJournal = () =>
	orNothing<CartJournal | undefined>(() =>
		run("readonly", (store) => store.get(ID)),
	);
export const writeJournal = (journal: CartJournal) =>
	orNothing(() => run("readwrite", (store) => store.put(journal, ID)));
