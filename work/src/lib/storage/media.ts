export const MEDIA_DB = 'fact-spreader-media'
export const MEDIA_STORE = 'media'

export interface MediaRecord {
	id: string
	tabId: number
	kind: 'image' | 'video'
	mimeType: string
	dataUrl: string
	createdAt: number
}

function openDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		if (typeof indexedDB === 'undefined') {
			reject(new Error('IndexedDB is not available'))
			return
		}
		const request = indexedDB.open(MEDIA_DB, 1)
		request.onupgradeneeded = () => {
			const db = request.result
			if (!db.objectStoreNames.contains(MEDIA_STORE)) {
				const store = db.createObjectStore(MEDIA_STORE, { keyPath: 'id' })
				store.createIndex('tabId', 'tabId', { unique: false })
			}
		}
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error ?? new Error('Could not open media database'))
	})
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
	})
}

export async function putMedia(record: MediaRecord): Promise<void> {
	const db = await openDb()
	try {
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(MEDIA_STORE, 'readwrite')
			tx.objectStore(MEDIA_STORE).put(record)
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error ?? new Error('Could not write media'))
		})
	} finally {
		db.close()
	}
}

export async function getMedia(id: string): Promise<MediaRecord | null> {
	const db = await openDb()
	try {
		const result = await requestToPromise(
			db.transaction(MEDIA_STORE).objectStore(MEDIA_STORE).get(id),
		)
		return (result as MediaRecord | undefined) ?? null
	} finally {
		db.close()
	}
}

export async function deleteMedia(id: string): Promise<void> {
	const db = await openDb()
	try {
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(MEDIA_STORE, 'readwrite')
			tx.objectStore(MEDIA_STORE).delete(id)
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error ?? new Error('Could not delete media'))
		})
	} finally {
		db.close()
	}
}

export async function deleteMediaForTab(tabId: number): Promise<void> {
	const db = await openDb()
	try {
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(MEDIA_STORE, 'readwrite')
			const store = tx.objectStore(MEDIA_STORE)
			const index = store.index('tabId')
			const request = index.openKeyCursor(IDBKeyRange.only(tabId))
			request.onsuccess = () => {
				const cursor = request.result
				if (cursor) {
					store.delete(cursor.primaryKey)
					cursor.continue()
				}
			}
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error ?? new Error('Could not delete media for tab'))
		})
	} finally {
		db.close()
	}
}

export async function clearAllMedia(): Promise<void> {
	const db = await openDb()
	try {
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(MEDIA_STORE, 'readwrite')
			tx.objectStore(MEDIA_STORE).clear()
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error ?? new Error('Could not clear media'))
		})
	} finally {
		db.close()
	}
}
