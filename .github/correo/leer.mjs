// Convierte los correos de movimientos del banco en movimientos para la app.
// uso: node leer.mjs <config.json> <correos.json>  -> imprime JSON { movements, skipped }
//
// correos.json: [{ id, date (ISO), from, subject, text }]
// config.json (privado, no va al repositorio):
//   since          ISO; correos anteriores se ignoran (los saldos ya los incluyen)
//   ownAccounts    { "<número destino>": "Nequi" }  transferencias a cuentas propias
//   payAccounts    { "<número destino>": { type, name, mark } }  transferir ahí es pagar esa deuda
//   nequiCredits   { "<número de crédito>": "<nombre de la deuda en la app>" }
//   incomeNames    { "<texto del banco>": "<nombre a mostrar>" }
//   payRules       [{ match: "<regex>", amount?: n, pays: { type: "fixed"|"debts", name } }]
// Cada movimiento lleva "ref" (comercio, llave QR o cuenta destino) para que la app aprenda sus categorías.
import { readFileSync } from 'node:fs';

const [cfgPath, mailPath] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const mails = JSON.parse(readFileSync(mailPath, 'utf8'));
const since = cfg.since ? new Date(cfg.since).getTime() : 0;

// "$61000.00", "$61,000.00", "$29.039,00", "$200000", "$164.988,65" -> pesos enteros
function money(s) {
  let t = String(s).replace(/[$\s]/g, '');
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/\.\d{1,2}$/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(/[.,]/g, '');
  return Math.round(Number(t));
}
// Fecha en hora de Colombia (UTC-5) a partir de la hora del correo.
const day = iso => new Date(new Date(iso).getTime() - 5 * 3600e3).toISOString().slice(0, 10);
const clean = s => String(s).replace(/\s+/g, ' ').trim();
const title = s => clean(s).toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());

const CATS = [
  [/\bEDS\b|ESTACION|TERPEL|PRIMAX|BIOMAX|TEXACO|MOBIL|GASOLIN|ZEUSS|SOAT|SEGUROS?\b|\bCDA\b|TECNO|DIAGNOSTI|MOTO/i, 'Moto'],
  [/TRAVEL|EXPRESO|BOLIVARIANO|COOTRANS|COPETRAN|RAPIDO|TAXI|UBER|DIDI|INDRIVE|PEAJE/i, 'Transporte'],
  [/\bD1\b|\bARA\b|EXITO|OLIMPICA|CARULLA|JUMBO|ALKOSTO|MERCA|SUPERM|PANADER|RESTAUR|PIZZ|POLLO|FRISBY|CORRAL|KFC|MCDONALD|BURGER|ASADERO|COMIDA|CAFE/i, 'Alimentación'],
  [/DROGU|FARMA|CRUZ VERDE|LOCATEL/i, 'Salud'],
  [/CLARO|MOVISTAR|TIGO|\bWOM\b/i, 'Teléfono'],
  [/HOTEL|HOSTAL|AIRBNB|BOOKING/i, 'Hospedaje'],
  [/NETFLIX|SPOTIFY|APPLE|GOOGLE|ANTHROPIC|CLAUDE|YOUTUBE|DISNEY|PRIME|\bHBO\b|\bMAX\b/i, 'Suscripciones'],
];
const catFor = name => (CATS.find(([re]) => re.test(name)) || [null, 'Otros'])[1];
const payFor = (name, amount) => {
  const r = (cfg.payRules || []).find(r => new RegExp(r.match, 'i').test(name) && (r.amount == null || r.amount === amount));
  return r ? r.pays : null;
};
// Si el comercio es una cuota conocida (Salud, Nu, Corporación...), el gasto la paga en la app.
// Con "mark": true, además queda marcada la cuota del mes del pago.
const payment = (name, amount, date) => {
  const p = payFor(name, amount);
  if (!p) return {};
  return { pays: { type: p.type, name: p.name }, month: p.mark ? date.slice(0, 7) : undefined };
};
const incomeName = raw => {
  const k = Object.keys(cfg.incomeNames || {}).find(k => clean(raw).toUpperCase().includes(k.toUpperCase()));
  return k ? cfg.incomeNames[k] : title(raw);
};
const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };

const movements = [], skipped = [];
for (const m of mails) {
  if (new Date(m.date).getTime() < since) continue;
  const text = clean(m.text);
  const date = day(m.date);
  const base = { k: 'gmail:' + m.id, date };
  let x;

  if (/bancolombia/i.test(m.from)) {
    const body = text.replace(/^.*?Bancolombia:\s*/i, '');
    if ((x = body.match(/Recibiste (?:un pago|una transferencia) por \$([\d.,]+) de (.+?) (?:a|en) tu cuenta/i))) {
      movements.push({ ...base, kind: 'ingreso', amount: money(x[1]), account: 'Bancolombia', desc: incomeName(x[2]), ref: 'de:' + clean(x[2]).toUpperCase() });
    } else if ((x = body.match(/Compraste \$([\d.,]+) en (.+?) con tu T\.?\s?Deb/i))) {
      const name = clean(x[2]), amount = money(x[1]);
      movements.push({ ...base, kind: 'gasto', amount, account: 'Bancolombia', desc: title(name), cat: catFor(name), ref: 'com:' + name.toUpperCase(), ...payment(name, amount, date) });
    } else if ((x = body.match(/Pagaste \$([\d.,]+) a (.+?) desde tu producto/i))) {
      const name = clean(x[2]), amount = money(x[1]);
      movements.push({ ...base, kind: 'gasto', amount, account: 'Bancolombia', desc: title(name), cat: catFor(name), ref: 'com:' + name.toUpperCase(), ...payment(name, amount, date) });
    } else if ((x = body.match(/pagaste \$([\d.,]+) por c[oó]digo QR .*?a la llave (\d+)/i))) {
      movements.push({ ...base, kind: 'gasto', amount: money(x[1]), account: 'Bancolombia', desc: 'Pago con QR', cat: 'Otros', ref: 'qr:' + x[2] });
    } else if ((x = body.match(/Transferiste \$([\d.,]+) desde tu cuenta \*?\d+ a la cuenta \*?(\d+)/i))) {
      const own = (cfg.ownAccounts || {})[x[2]];
      // Cuentas a las que pasas plata para pagar una deuda (p. ej. la Cuenta Nu para la tarjeta).
      const payTo = Object.entries(cfg.payAccounts || {}).find(([n]) => x[2].endsWith(n) || n.endsWith(x[2]));
      if (payTo) {
        const amount = money(x[1]), p = payTo[1];
        movements.push({ ...base, kind: 'gasto', amount, account: 'Bancolombia', desc: p.name, cat: 'Deudas',
          pays: { type: p.type, name: p.name }, month: p.mark ? date.slice(0, 7) : undefined });
      } else if (own) movements.push({ ...base, kind: 'transfer', amount: money(x[1]), account: 'Bancolombia', to: own });
      else movements.push({ ...base, kind: 'gasto', amount: money(x[1]), account: 'Bancolombia', desc: 'Transferencia a *' + x[2].slice(-4), cat: 'Otros', ref: 'cta:' + x[2] });
    } else if ((x = body.match(/Retiraste \$([\d.,]+) en (.+?) de tu T/i))) {
      movements.push({ ...base, kind: 'transfer', amount: money(x[1]), account: 'Bancolombia', to: 'Efectivo' });
    } else {
      skipped.push({ id: m.id, date, text: body.slice(0, 160) });
    }
    continue;
  }

  if (/nequi/i.test(m.from) && /pago exitoso/i.test(m.subject)) {
    const num = (text.match(/n[uú]mero (\d{8,})/i) || [])[1];
    const total = (text.match(/Pagaste en \*?total\*? \$([\d.,]+)/i) || [])[1];
    const capital = (text.match(/\*?capital\*? fue \$([\d.,]+)/i) || [])[1];
    const name = (cfg.nequiCredits || {})[num];
    if (!name || !total) { skipped.push({ id: m.id, date, text: text.slice(0, 160) }); continue; }
    // "tu cuota del 07 de Diciembre de 2026" es la cuota de ese mes; "cuotas vencidas" son atrasos.
    const q = text.match(/tu cuota del \d{1,2} de (\w+) de (\d{4})/i);
    const month = q && MESES[q[1].toLowerCase()] ? q[2] + '-' + String(MESES[q[1].toLowerCase()]).padStart(2, '0') : undefined;
    movements.push({
      ...base, kind: 'gasto', amount: money(total), account: 'Nequi', desc: name,
      pays: { type: 'debts', name }, capital: capital ? money(capital) : undefined, month,
      note: (month ? 'Cuota' : 'Cuotas vencidas') + ' - desde el correo de Nequi',
    });
    continue;
  }

  skipped.push({ id: m.id, date, text: text.slice(0, 160) });
}

console.log(JSON.stringify({ movements, skipped }, null, 1));
