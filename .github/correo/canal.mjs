// Agrega un envío al archivo cifrado datos.enc.json sin perder los anteriores.
// uso: node canal.mjs <auth> <envio.json> <datos.enc.json>
//   auth        secreto "auth" del registro de avisos del iPhone (privado)
//   envio.json  cuerpo del envío, p. ej. { "movements": [...] }
// Los movimientos cuya llave ya está en un envío anterior se descartan.
// Sale con código 3 si no queda nada nuevo que enviar.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const [auth, bodyPath, file] = process.argv.slice(2);
if (!auth || !bodyPath || !file) { console.error('uso: node canal.mjs <auth> <envio.json> <datos.enc.json>'); process.exit(1); }
const key = createHash('sha256').update(auth).digest();
const KEEP_DAYS = 45, KEEP_MAX = 80;

let batches = [], lastId = 0;
if (existsSync(file)) {
  const box = JSON.parse(readFileSync(file, 'utf8'));
  const raw = Buffer.from(box.data, 'base64');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
  d.setAuthTag(raw.subarray(raw.length - 16));
  const plain = JSON.parse(Buffer.concat([d.update(raw.subarray(0, raw.length - 16)), d.final()]).toString('utf8'));
  lastId = box.id;
  batches = plain.batches || [{ id: box.id, body: plain }];
}

const body = JSON.parse(readFileSync(bodyPath, 'utf8'));
const seen = new Set(batches.flatMap(b => (b.body.movements || []).map(m => m.k)));
if (body.movements) body.movements = body.movements.filter(m => !seen.has(m.k));
const empty = Object.values(body).every(v => (Array.isArray(v) ? !v.length : !v || !Object.keys(v).length));
if (empty) { console.log('nada nuevo'); process.exit(3); }

const id = Math.max(lastId, ...batches.map(b => b.id)) + 1;
const cutoff = Date.now() - KEEP_DAYS * 864e5;
batches = batches.filter(b => !b.t || b.t >= cutoff).slice(-(KEEP_MAX - 1));
batches.push({ id, t: Date.now(), body });

const iv = randomBytes(12);
const c = createCipheriv('aes-256-gcm', key, iv);
const json = JSON.stringify({ batches });
const data = Buffer.concat([c.update(json, 'utf8'), c.final(), c.getAuthTag()]);
writeFileSync(file, JSON.stringify({ id, iv: iv.toString('base64'), data: data.toString('base64') }) + '\n');
console.log('envío', id, 'con', (body.movements || []).length, 'movimientos');
