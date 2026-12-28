"use strict";

const SPIKE_SERVER = "http://127.0.0.1:8731";
const SPIKE_DB_NAME = "fact-spreader-media";
const SPIKE_STORE = "media";

function spikeId(prefix) {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeJson(str) {
  try { return JSON.parse(str); } catch { return null; }
}

async function spikePost(kind, payload) {
  const body = { kind, payload, at: Date.now(), atIso: new Date().toISOString() };
  try {
    const res = await fetch(SPIKE_SERVER + "/result", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    return { ok: res.ok, status: res.status };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

function spikeOpenMediaDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SPIKE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SPIKE_STORE)) {
        const os = db.createObjectStore(SPIKE_STORE, { keyPath: "id" });
        os.createIndex("tabId", "tabId");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("idb open failed"));
    req.onblocked = () => reject(new Error("idb open blocked"));
  });
}

async function spikeIdbPut(record) {
  const db = await spikeOpenMediaDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(SPIKE_STORE, "readwrite");
      tx.objectStore(SPIKE_STORE).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("idb tx error"));
      tx.onabort = () => reject(tx.error || new Error("idb tx abort"));
    });
  } finally {
    db.close();
  }
}

async function spikeIdbGet(id) {
  const db = await spikeOpenMediaDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(SPIKE_STORE, "readonly");
      const req = tx.objectStore(SPIKE_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error("idb get error"));
    });
  } finally {
    db.close();
  }
}

async function spikeIdbGetAllIds() {
  const db = await spikeOpenMediaDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(SPIKE_STORE, "readonly");
      const req = tx.objectStore(SPIKE_STORE).getAllKeys();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error("idb getAllKeys error"));
    });
  } finally {
    db.close();
  }
}

function spikeDescribeRecord(rec) {
  if (!rec) return null;
  return {
    id: rec.id,
    tabId: rec.tabId,
    createdAt: rec.createdAt,
    note: rec.note || null,
    hasBlobProp: "blob" in rec,
    isBlob: typeof Blob !== "undefined" && rec.blob instanceof Blob,
    blobSize: rec.blob && typeof rec.blob.size === "number" ? rec.blob.size : null,
    blobType: rec.blob && rec.blob.type ? rec.blob.type : null,
  };
}
