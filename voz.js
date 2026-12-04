// Mis Finanzas · Registro por voz
// Convierte una frase dicha en español de Colombia en un movimiento:
//   "almuerzo quince mil con Nequi"            -> gasto $15.000, Nequi, Alimentación
//   "me pagó mi tía cien mil a Nequi"          -> ingreso $100.000, Nequi
//   "pasé cincuenta mil de Bancolombia a Nequi" -> transferencia
// No guarda nada: solo interpreta. La app muestra el resultado para que lo confirmes.

const VOZ_NUM = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
  diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23,
  veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
  treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
  cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300,
  cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600,
  setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900,
  medio: 0.5, media: 0.5,
};
// "mil", "luca(s)" = mil pesos; "millón", "palo(s)" = un millón (como se dice en Colombia).
const VOZ_MULT = { mil: 1e3, luca: 1e3, lucas: 1e3, millon: 1e6, millones: 1e6, palo: 1e6, palos: 1e6 };

// Palabras que delatan la categoría. Se busca la primera categoría que exista en la app.
const VOZ_CATS = [
  [/almuerz|desayun|comida|cena|mercad|tienda|\bpan\b|panader|restaurant|corrientazo|empanad|pollo|pizza|hamburgues|perro caliente|fruta|carne|arepa|tinto|\bcafe|gaseosa|onces|domicilio|rappi|mecato|galguer|\bd1\b|\bara\b|exito|olimpica|supermercado|huevos|leche|arroz|salchipapa|helado|jugo|almorz|desayun/, ['Alimentación', 'Mercado', 'Comida']],
  [/gasolin|tanque|\bmoto\b|aceite|llanta|taller|lavad|repuesto|\bsoat\b|tecnomecanica|tecno\b|parqueader|casco|cadena/, ['Moto', 'Transporte']],
  [/pasaje|\bbus\b|buseta|taxi|uber|didi|indrive|mototaxi|peaje|flota|tiquete|colectivo|transporte|viaje|bolivariano|expreso/, ['Transporte']],
  [/drogueri|medicament|pastilla|medico|cita|farmacia|consulta|odontolog|examen|remedio|vacuna/, ['Salud']],
  [/recarga|\bplan\b|celular|minutos|datos/, ['Teléfono', 'Teléfono + Plan', 'Servicios']],
  [/\bluz\b|energia|enel/, ['Luz', 'Servicios']],
  [/\bagua\b|acueducto/, ['Agua', 'Servicios']],
  [/\bgas\b|alcanos/, ['Gas', 'Servicios']],
  [/internet|wifi/, ['Internet', 'Servicios']],
  [/arriendo/, ['Arriendo']],
  [/netflix|spotify|youtube|disney|\bmax\b|prime|suscripci|claude|icloud/, ['Suscripciones']],
  [/cerveza|trago|guaro|aguardiente|rumba|fiesta|discoteca|\bcine\b|juego|free fire|diamantes|billar|apuesta/, ['Entretenimiento', 'Otros']],
  [/ropa|zapato|tenis|camisa|camiseta|pantalon|jean|chaqueta|gorra/, ['Ropa']],
  [/universidad|curso|libro|fotocopia|utiles escolares|matricula|colegio|especializacion|semestre/, ['Educación']],
  [/regalo|cumplea|detalle|flores|ofrenda/, ['Regalos', 'Otros']],
  [/hotel|hostal|hospedaje|airbnb/, ['Hospedaje']],
  [/peluquer|barberi|corte de pelo|aseo|jabon|detergente|shampoo|crema dental/, ['Cuidado personal', 'Otros']],
  [/perro|gato|mascota|veterinari|concentrado/, ['Mascotas']],
];

const voz_norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Partes de la frase que no son la descripción.
const VOZ_RELLENO = new Set(('hoy ayer antier anteayer gaste gasto pague pago compre compro me di dio fui fue ' +
  'en con de del desde a al para por el la los las un una unos unas y que lo le pesos peso plata total ' +
  'cuenta tarjeta registra registrar anota anotar pon poner un ingreso egreso salida entrada valor ' +
  'hola oye ey bueno listo ok okay vale eh este esta prueba probando hagamos hago haga vamos voy va quiero queria ' +
  'necesito favor porfa porfavor gracias claude app aplicacion').split(' '));

// Lee un número escrito con cifras: "15.000", "15,000", "$15.000", "1,5", "20".
function vozCifra(t) {
  t = t.replace(/^\$/, '').replace(/\$$/, '');
  if (/^\d{1,3}([.,\s]\d{3})+$/.test(t)) return Number(t.replace(/[.,\s]/g, ''));
  if (/^\d+[.,]\d{1,2}$/.test(t)) return Number(t.replace(',', '.'));
  if (/^\d+$/.test(t)) return Number(t);
  return null;
}

// Busca los montos dichos en la frase. Devuelve [{ value, start, end }] por posición de palabra.
function vozMontos(words) {
  const out = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    if (vozCifra(w) === null && !(w in VOZ_NUM) && !(w in VOZ_MULT)) { i++; continue; }
    // "un"/"una" solos suelen ser artículos ("una empanada"): solo cuentan si les sigue un número o "mil".
    if ((w === 'un' || w === 'una' || w === 'medio' || w === 'media') && !(words[i + 1] in VOZ_MULT)) { i++; continue; }
    let total = 0, cur = 0, j = i, any = false;
    while (j < words.length) {
      const x = words[j], c = vozCifra(x);
      if (c !== null) { cur += c; any = true; }
      else if (x in VOZ_NUM) { cur += VOZ_NUM[x]; any = true; }
      else if (x in VOZ_MULT) {
        const m = VOZ_MULT[x];
        if (m === 1e6) { total = (total + (cur || 1)) * 1e6; cur = 0; }
        else { total += (cur || 1) * m; cur = 0; }
        any = true;
      }
      else if (x === 'y' && any && (words[j + 1] in VOZ_NUM || vozCifra(words[j + 1] || '') !== null)) { /* "treinta y cinco" */ }
      else break;
      j++;
    }
    if (any) out.push({ value: Math.round(total + cur), start: i, end: j });
    i = j > i ? j : i + 1;
  }
  return out;
}

// Encuentra las cuentas que se nombran, con su posición.
function vozCuentas(words, accounts) {
  const found = [];
  const alias = a => {
    const n = voz_norm(a.name);
    if (/efectivo|fisico|billetera/.test(n)) return ['efectivo', 'fisico', 'cash', 'billete', 'billetes', 'mano', 'bolsillo'];
    if (/^nu$|cuenta nu|nu ahorros/.test(n)) return ['nu'];
    // El dictado del iPhone a veces oye "Nike", "Neki" o "Nequis" cuando dices Nequi.
    if (/nequi/.test(n)) return ['nequi', 'nequis', 'neki', 'nekis', 'nike', 'nikes', 'neky', 'neque', 'enequi', 'x', 'equis'];
    if (/bancolombia/.test(n)) return ['bancolombia', 'banco', 'bancol', 'bancolombias'];
    return [n.split(' ')[0]];
  };
  accounts.forEach(a => {
    const keys = alias(a);
    const efectivo = keys.includes('efectivo');
    words.forEach((w, i) => {
      if (keys.includes(w) || (efectivo && w === 'plata' && words[i - 1] === 'en')) found.push({ acc: a, i });
    });
  });
  // "en plata" / "en físico" casi siempre es efectivo.
  return found.sort((x, y) => x.i - y.i);
}

function vozCategoria(text, desc, ctx) {
  const n = voz_norm(text);
  // 1) Lo que ya registraste antes con el mismo nombre manda.
  const d = voz_norm(desc);
  if (d) {
    const prev = [...(ctx.expenses || [])].reverse().find(e => voz_norm(e.desc) === d);
    if (prev && ctx.categories.some(c => c.id === prev.catId)) return prev.catId;
  }
  // 2) Palabras clave.
  for (const [re, names] of VOZ_CATS) {
    if (!re.test(n)) continue;
    for (const name of names) {
      const c = ctx.categories.find(c => voz_norm(c.name) === voz_norm(name));
      if (c) return c.id;
    }
  }
  const otros = ctx.categories.find(c => voz_norm(c.name) === 'otros');
  return otros ? otros.id : (ctx.categories[0] || {}).id;
}

function vozFecha(n, today) {
  const d = new Date(today + 'T12:00:00');
  if (/\b(antier|anteayer|antes de ayer)\b/.test(n)) d.setDate(d.getDate() - 2);
  else if (/\bayer\b/.test(n)) d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

// El dictado de Apple no conoce "Nequi": escribe "X", "Nike", "Neki"... Se corrige para que veas lo que dijiste.
function vozCorregir(text, accounts) {
  let t = String(text || '');
  if ((accounts || []).some(a => /nequi/i.test(a.name)))
    t = t.replace(/(^|[\s,.¿¡])(?:nequis|nekis?|nikes?|neky|nequí)(?=$|[\s,.?!])/gi, '$1Nequi')
      // "X" solo cuando va como cuenta: "desde mi X", "a X", "con X" (no en "2 x 10 mil").
      .replace(/\b(mi|de|desde|del|a|al|para|con|por|en)\s+(?:x|equis)(?=$|[\s,.?!])/gi, '$1 Nequi');
  return t;
}

// ctx: { accounts, categories, expenses, defaultAccId, today: 'YYYY-MM-DD' }
function parseVoz(text, ctx) {
  const raw = String(text || '').trim();
  const n = voz_norm(raw).replace(/[¿?¡!;:]|,(?!\d)|(?<!\d),/g, ' ').replace(/\$\s+/g, '$');
  const words = n.split(/\s+/).filter(Boolean)
    // "15mil" -> "15 mil"
    .flatMap(w => { const m = w.match(/^(\$?\d[\d.,]*)(mil|lucas?|millones|millon|palos?)$/); return m ? [m[1], m[2]] : [w]; });
  const res = { text: raw, kind: 'gasto', amount: 0, accountId: null, toId: null, catId: null, desc: '', date: vozFecha(n, ctx.today) };

  const montos = vozMontos(words);
  const monto = montos.sort((a, b) => b.value - a.value)[0];
  if (monto) res.amount = monto.value;

  const cuentas = vozCuentas(words, ctx.accounts);
  // La palabra que va antes de una cuenta, saltando "mi", "la", "cuenta": "desde mi Nequi" -> "desde".
  const antesDe = i => { let j = i - 1; while (j >= 0 && /^(mi|mis|la|el|tu|cuenta|cuentica)$/.test(words[j])) j--; return words[j]; };
  const distintas = [...new Map(cuentas.map(c => [c.acc.id, c])).values()];

  const esRetiro = /\b(retire|saque|sacar|retiro)\b/.test(n) && /\b(cajero|efectivo|plata|bancolombia)\b/.test(n);
  const verboTransfer = /\b(pase|pasar|paso|transferi|transferir|transfiero|transfiriendo|movi|mover|envie|enviar|mande|mandar|recargue|cargue)\b/.test(n);
  // "voy a transferir mil de [algo que no entendí] a Bancolombia": si solo se reconoce una de tus cuentas,
  // la otra se deduce (entre Bancolombia y Nequi es casi siempre la otra).
  if (verboTransfer && distintas.length === 1 && ctx.accounts.length >= 2) {
    const una = distintas[0], antes = antesDe(una.i);
    const otra = ctx.accounts.find(a => a.id !== una.acc.id && /nequi|bancolombia/i.test(a.name)) || ctx.accounts.find(a => a.id !== una.acc.id);
    const deOrigen = ['de', 'desde', 'del'].includes(antes);
    const fake = { acc: otra, i: deOrigen ? una.i + 1 : una.i - 1 };
    if (deOrigen) distintas.push(fake); else distintas.unshift(fake);
    res.otraDeducida = true;
  }
  const esTransfer = verboTransfer && distintas.length >= 2;
  const esIngreso = /\b(me pagaron|me pago|me pagan|me mandaron|me mando|me enviaron|me envio|me consignaron|me consigno|me transfirieron|me transfirio|recibi|me llego|me llegaron|me entro|me entraron|ingreso|me dieron|me dio|me abonaron|me abono|me devolvieron|me devolvio|me prestaron|me presto|cobre|vendi|gane|sueldo|salario|quincena|nomina)\b/.test(n);

  if (esTransfer) {
    res.kind = 'transfer';
    // "de X a Y": el origen es la cuenta que va después de "de/desde"; si no, la primera que se nombra.
    const idx = w => antesDe(w.i);
    const from = distintas.find(c => ['de', 'desde', 'del'].includes(idx(c))) || distintas[0];
    const to = distintas.find(c => c !== from && ['a', 'al', 'para', 'hacia', 'en'].includes(idx(c))) || distintas.find(c => c !== from);
    res.accountId = from.acc.id; res.toId = to.acc.id;
  } else if (esRetiro) {
    res.kind = 'transfer';
    const banco = ctx.accounts.find(a => /bancolombia/i.test(a.name)) || ctx.accounts[0];
    const efec = ctx.accounts.find(a => /efectivo|fisico/i.test(voz_norm(a.name)));
    res.accountId = (distintas.find(c => c.acc !== efec) || { acc: banco }).acc.id;
    res.toId = efec ? efec.id : null;
    if (!efec) res.kind = 'gasto';
  } else {
    res.kind = esIngreso ? 'ingreso' : 'gasto';
    const c = cuentas[0];
    // Sin cuenta dicha: los ingresos casi siempre llegan a Bancolombia; los gastos van a la última cuenta que usaste por voz.
    const banco = ctx.accounts.find(a => /bancolombia/i.test(a.name));
    res.accountId = c ? c.acc.id : (res.kind === 'ingreso' && banco ? banco.id : (ctx.defaultAccId || (ctx.accounts[0] || {}).id));
    res.accountGuessed = !c;
  }

  // Descripción: lo que queda al quitar el monto, las cuentas y las palabras de relleno.
  const skip = new Set();
  if (monto) for (let i = monto.start; i < monto.end; i++) skip.add(i);
  cuentas.forEach(c => skip.add(c.i));
  const VERBO = /^(me|pagaron|mandaron|mando|envio|enviaron|consignaron|transfirieron|recibi|llego|llegaron|entro|entraron|dieron|abonaron|abono|devolvieron|devolvio|prestaron|presto|pase|pasar|paso|transferi|transferir|movi|mover|envie|mande|retire|saque|sacar|cajero|gaste|gasto|pague|pago|compre|compro|hoy|ayer|antier|anteayer)$/;
  const util = (w, i) => !skip.has(i) && !VOZ_RELLENO.has(w) && !VERBO.test(w) && !(w in VOZ_MULT) && vozCifra(w) === null;
  const idx = words.map((w, i) => (util(w, i) ? i : -1)).filter(i => i >= 0);
  // Para recuperar tildes y mayúsculas, se toman las palabras de la frase original en la misma posición.
  const origWords = raw.replace(/[¿?¡!;:]|,(?!\d)|(?<!\d),/g, ' ').split(/\s+/).filter(Boolean)
    .flatMap(w => { const m = w.match(/^(\$?\d[\d.,]*)(mil|lucas?|millones|millon|palos?)$/i); return m ? [m[1], m[2]] : [w]; });
  const orig = i => (origWords.length === words.length ? origWords[i] : (origWords.find(o => voz_norm(o) === words[i]) || words[i]));
  let desc = '';
  if (idx.length) {
    // El tramo entre la primera y la última palabra útil, sin el monto ni las cuentas: "lavada de moto", "pan y leche".
    const tramo = [];
    for (let i = idx[0]; i <= idx[idx.length - 1]; i++) if (!skip.has(i) && !VERBO.test(words[i])) tramo.push(orig(i));
    desc = tramo.join(' ');
  }
  if (res.kind === 'ingreso') {
    // "me pagó mi tía" -> "Mi tía"; "me pagaron de la universidad" -> "Universidad"
    const m = raw.match(/\b(?:de|del)\s+(?:la\s+|el\s+)?([A-Za-zÁÉÍÓÚáéíóúñÑ ]+?)(?:\s+(?:a|al|en|por|con)\b|$)/);
    const quien = raw.match(/\bme\s+\S+\s+(mi\s+\S+|el\s+\S+|la\s+\S+|[A-ZÁÉÍÓÚ]\S+)/i);
    if (!desc && quien) desc = quien[1];
    if (!desc && m) desc = m[1];
  }
  if (res.kind === 'transfer') desc = '';
  desc = desc.replace(/\s+/g, ' ').trim();
  res.desc = desc ? desc.charAt(0).toUpperCase() + desc.slice(1) : '';
  if (res.kind === 'gasto') {
    res.catId = vozCategoria(n, res.desc, ctx);
    if (!res.desc) { const c = ctx.categories.find(c => c.id === res.catId); res.desc = c ? c.name : 'Gasto'; }
  }
  if (res.kind === 'ingreso' && !res.desc) res.desc = 'Ingreso';
  return res;
}

// ───────── Cuotas y pagos fijos ─────────
// "pagué la cuota de la Corporación", "ya pagué el arriendo", "pagué el SOAT por Nequi".
const VOZ_PAGO = /\b(pague|pagar|pago|pagamos|cancele|cancelar|abone|abonar|abono|pagando|ya pague)\b/;
// [cómo lo dices, cómo se llama en la app]
const VOZ_OBL_ALIAS = [
  [/\btarjeta\b|\bnu\b/, /tarjeta|^nu$/], [/especializacion/, /especializacion/], [/\bcredito\b/, /credito/],
  [/celular|telefono|\bplan\b|claro|comcel/, /telefono/], [/tecno|tecnomecanica|revision/, /tecnomecanica/],
  [/\bsoat\b|seguro de la moto|seguro obligatorio/, /soat/], [/impuesto/, /impuesto/], [/corporacion|\bcorpo\b/, /corporacion/],
  [/arriendo|alquiler/, /arriendo/], [/\bluz\b|energia|enel/, /^luz/], [/\bagua\b|acueducto/, /^agua/], [/\bgas\b|alcanos/, /^gas\b/],
  [/internet|wifi|chilco/, /internet/], [/\bsalud\b|\beps\b|planilla|compensar|seguridad social/, /salud/], [/claude/, /claude/],
];
const VOZ_OBL_GENERICAS = ['moto', 'nequi', 'bancolombia', 'efectivo', 'plan', 'pago', 'cuota'];

// ctx.obligations: [{ type, id, name, amount, paid }]. Devuelve la que nombras, o null.
function vozObligacion(text, ctx) {
  const n = voz_norm(text);
  if (!VOZ_PAGO.test(n) && !/\bcuota\b/.test(n)) return null;
  const conTarjeta = /\bcon (la )?(tarjeta|nu)\b/.test(n);       // "almuerzo con la tarjeta Nu" es una compra, no el pago
  const dicho = (vozMontos(n.split(/\s+/)).sort((a, b) => b.value - a.value)[0] || {}).value || 0;
  const cands = [];
  (ctx.obligations || []).forEach(o => {
    const on = voz_norm(o.name);
    let score = 0;
    VOZ_OBL_ALIAS.forEach(([said, name]) => {
      if (conTarjeta && name.source.includes('tarjeta')) return;
      if (said.test(n) && name.test(on)) score += 2;
    });
    on.split(/[^a-z0-9]+/).filter(w => w.length > 3 && !VOZ_OBL_GENERICAS.includes(w) && !/^\d+$/.test(w))
      .forEach(w => { if (new RegExp('\\b' + w + '\\b').test(n)) score += 1; });
    // Un monto muy pequeño frente a la cuota es otra cosa ("pagué una botella de agua 2 mil").
    if (score && dicho && ((o.amount > 0 && dicho < o.amount * 0.3) || dicho < 10000)) score = 0;
    if (score) cands.push({ o, score });
  });
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score || (a.o.paid ? 1 : 0) - (b.o.paid ? 1 : 0));
  if (cands[1] && cands[1].score === cands[0].score && !!cands[1].o.paid === !!cands[0].o.paid) return null; // ambiguo
  return { ...cands[0].o, dicho };
}

// ───────── Varias cosas en una frase ─────────
// "almuerzo quince mil y pasaje tres mil" -> ["almuerzo quince mil", "pasaje tres mil"].
// No parte "treinta y cinco mil" ni "pan y leche 8.500" (cada parte debe tener su propio monto).
const VOZ_DECENAS = new Set(['veinte', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa']);
function vozDividir(text) {
  const raw = String(text || '').replace(/,(?!\d)|(?<!\d),/g, ' , ').replace(/\s+/g, ' ').trim();
  const orig = raw.split(' ');
  const w = orig.map(voz_norm);
  const trozos = [[]];
  for (let i = 0; i < orig.length; i++) {
    const sep = w[i] === ',' || w[i] === ';' || w[i] === 'tambien' || w[i] === 'ademas' || w[i] === 'luego' ||
      (w[i] === 'y' && !((VOZ_DECENAS.has(w[i - 1]) || /^\d+$/.test(w[i - 1] || '')) && (w[i + 1] in VOZ_NUM)));
    if (sep) { if (trozos[trozos.length - 1].length) trozos.push([]); continue; }
    trozos[trozos.length - 1].push(orig[i]);
  }
  const partes = trozos.filter(t => t.length).map(t => t.join(' '));
  const tieneMonto = s => vozMontos(voz_norm(s).split(/\s+/).flatMap(x => { const m = x.match(/^(\$?\d[\d.,]*)(mil|lucas?|millones|millon|palos?)$/); return m ? [m[1], m[2]] : [x]; })).some(m => m.value > 0);
  // Las partes sin monto se pegan a la siguiente ("pan y leche 8.500") o a la anterior si es la última.
  const out = [];
  let pend = '';
  partes.forEach(p => {
    const s = (pend ? pend + ' y ' : '') + p;
    if (tieneMonto(p)) { out.push(s); pend = ''; } else pend = s;
  });
  if (pend) { if (out.length) out[out.length - 1] += ' ' + pend; else out.push(pend); }
  return out.length ? out : [String(text || '')];
}

if (typeof module !== 'undefined') module.exports = { parseVoz, vozMontos, vozCorregir, vozObligacion, vozDividir };
