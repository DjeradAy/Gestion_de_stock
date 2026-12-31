import { randomUUID } from 'node:crypto';
import { catalogue } from './src/catalogue.js';
import { dayOf, summarize } from './src/stock.js';

export function initialState() {
  return { products: catalogue.map(([name, unit]) => ({ id: randomUUID(), name, unit, price: null })),
    movements: [], receipts: [] };
}

const key = value => value.normalize('NFC').trim().toLocaleLowerCase('fr');
const productFor = (data, id) => {
  const product = data.products.find(item => item.id === id);
  if (!product) throw new Error('Article introuvable.');
  return product;
};

function quantityOf(value, product) {
  const text = String(value).trim().replace(',', '.');
  const pattern = product.unit === 'pièce' ? /^\d{1,6}$/ : /^\d{1,6}(\.\d{1,3})?$/;
  if (!pattern.test(text)) throw new Error(product.name + ' : quantité invalide.');
  return product.unit === 'pièce' ? Number(text) : Math.round(Number(text) * 1000);
}

function priceOf(value) {
  const text = String(value ?? '').trim().replace(',', '.');
  if (!text) return null;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(text)) throw new Error('Prix invalide.');
  return Math.round(Number(text) * 100);
}

export function apply(data, action, payload, now = new Date()) {
  const day = dayOf(now);
  const time = now.toISOString();
  const summary = summarize(data, day);
  const record = (product, quantity, type, location = 'reserve', extras = {}) => {
    data.movements.push({ productId: product.id, quantity, type, location, day, time, ...extras });
  };
  if (action === 'product') {
    const name = String(payload.name ?? '').trim();
    if (!name || name.length > 100) throw new Error('Saisis un nom de 1 à 100 caractères.');
    if (data.products.some(item => key(item.name) === key(name))) throw new Error('Ce nom existe déjà.');
    if (!['pièce', 'kg', 'L'].includes(payload.unit)) throw new Error('Unité invalide.');
    data.products.push({ id: randomUUID(), name, unit: payload.unit, price: null });
    return;
  }
  if (action === 'price') {
    const product = productFor(data, payload.productId);
    if (product.unit !== 'pièce') throw new Error('Les ventes sont enregistrées à la pièce.');
    product.price = priceOf(payload.price);
    return;
  }
  if (action === 'reception' || action === 'sale' || action === 'transfer') {
    const batch = Object.entries(payload.values ?? {}).filter(([, value]) => value !== '');
    if (!batch.length) throw new Error('Renseigne au moins une quantité.');
    const reference = String(payload.reference ?? '').trim();
    if (reference.length > 80) throw new Error('Référence de bon trop longue.');
    if (action === 'reception' && reference && data.receipts.some(item => key(item) === key(reference))) {
      throw new Error('Cette référence de bon a déjà été validée.');
    }
    const rows = batch.map(([id, value]) => {
      const product = productFor(data, id);
      let quantity = quantityOf(value, product);
      if (action === 'sale') {
        if (product.unit !== 'pièce' || product.price === null) throw new Error('Renseigne un prix pour cet article.');
        if (payload.day !== day) throw new Error('La journée a changé. Vérifie ta saisie.');
        if (payload.mode === 'total') quantity -= summary.sales.get(id)?.units ?? 0;
        if (quantity < 0) throw new Error(product.name + ' : total inférieur aux ventes déjà enregistrées.');
        if (quantity > (summary.shop.get(id) ?? 0)) throw new Error(product.name + ' : stock boutique insuffisant.');
      }
      if (action === 'transfer' && quantity > (summary.reserve.get(id) ?? 0)) {
        throw new Error(product.name + ' : stock réserve insuffisant.');
      }
      return { product, quantity };
    }).filter(row => row.quantity > 0);
    if (!rows.length) throw new Error('Aucune quantité à enregistrer.');
    for (const { product, quantity } of rows) {
      if (action === 'sale') record(product, -quantity, 'sale', 'shop', { price: product.price });
      if (action === 'transfer') record(product, -quantity, 'transfer');
      if (action === 'reception') record(product, quantity, 'reception', 'reserve', { reference });
    }
    if (action === 'reception' && reference) data.receipts.push(reference);
    return;
  }
  if (action === 'inventory') {
    const product = productFor(data, payload.productId);
    const { location, type } = payload;
    if (!['reserve', 'shop'].includes(location) || !['entry', 'loss', 'adjustment'].includes(type)) {
      throw new Error('Mouvement invalide.');
    }
    const stock = summary[location].get(product.id) ?? 0;
    const value = quantityOf(payload.quantity, product);
    const delta = { entry: value, loss: -value, adjustment: value - stock }[type];
    if (stock + delta < 0) throw new Error('Stock insuffisant.');
    if (!delta) throw new Error('Ce mouvement ne change pas le stock.');
    record(product, delta, type, location);
    return;
  }
  throw new Error('Action inconnue.');
}
