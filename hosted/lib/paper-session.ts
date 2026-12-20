import { accepts, type Pair } from "./alpaca-direct";
import { api } from "./client-api";
const slot = "myfinance.ap132";
const lifetime = 12 * 60 * 60 * 1000;
type Ticket = { id: string; iv: number[]; sealed: number[]; until: number };
const bytes = (v: string) => new TextEncoder().encode(v);
const scope = async () => (await api<{ scope: string }>("session")).scope;
function store(
  id: string,
  action: "get" | "delete" | "put",
  key?: CryptoKey,
  until?: number,
) {
  return new Promise<CryptoKey | undefined>((resolve, reject) => {
    const req = indexedDB.open("myfinance.session.v1", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("keys");
    req.onerror = req.onblocked = () =>
      reject(Error("Local session storage unavailable"));
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("keys", "readwrite");
      const keys = tx.objectStore("keys");
      let item: CryptoKey | undefined;
      const cursor = keys.openCursor();
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (c) {
          if (c.value.until <= Date.now()) c.delete();
          c.continue();
        }
      };
      if (action === "delete") keys.delete(id);
      if (action === "put") keys.put({ key, until }, id);
      if (action === "get") {
        const q = keys.get(id);
        q.onsuccess = () => {
          if (q.result?.until > Date.now()) item = q.result.key;
        };
      }
      tx.oncomplete = () => {
        db.close();
        resolve(item);
      };
      tx.onabort = tx.onerror = () => {
        db.close();
        reject(Error("Local key unavailable"));
      };
    };
  });
}
export async function forget() {
  try {
    const raw = sessionStorage.getItem(slot);
    sessionStorage.removeItem(slot);
    if (raw) {
      const ticket = JSON.parse(raw);
      if (typeof ticket.id === "string") await store(ticket.id, "delete");
    }
  } catch {}
}
export async function remember(p: Pair) {
  if (!accepts(p)) throw Error();
  const identity = await scope();
  if (!identity) throw Error();
  const id = crypto.randomUUID(),
    iv = crypto.getRandomValues(new Uint8Array(12)),
    until = Date.now() + lifetime;
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: bytes(identity + id + until) },
    key,
    bytes(JSON.stringify(p)),
  );
  await forget();
  await store(id, "put", key, until);
  try {
    sessionStorage.setItem(
      slot,
      JSON.stringify({
        id,
        until,
        iv: Array.from(iv),
        sealed: Array.from(new Uint8Array(sealed)),
      }),
    );
  } catch {
    await store(id, "delete");
    throw Error();
  }
  return until;
}
export async function recall() {
  const raw = sessionStorage.getItem(slot);
  if (!raw) return null;
  const t: Ticket = JSON.parse(raw);
  if (
    !Number.isSafeInteger(t.until) ||
    t.until <= Date.now() ||
    t.until > Date.now() + lifetime
  ) {
    await forget();
    return null;
  }
  const [id, key] = await Promise.all([scope(), store(t.id, "get")]);
  if (!key || !id) throw Error();
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: new Uint8Array(t.iv),
      additionalData: bytes(id + t.id + t.until),
    },
    key,
    new Uint8Array(t.sealed),
  );
  const pair = JSON.parse(new TextDecoder().decode(plain));
  if (!accepts(pair)) throw Error();
  return { pair, until: t.until };
}
