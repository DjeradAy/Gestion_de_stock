export const labels = {
  reception: 'Réception', entry: 'Entrée directe', transfer: 'Sortie vers la boutique',
  sale: 'Vente', loss: 'Perte', adjustment: 'Inventaire',
};

export function dayOf(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(date);
}

export function summarize(data, day) {
  const reserve = new Map();
  const shop = new Map();
  const sales = new Map();
  let revenue = 0;
  let units = 0;
  for (const movement of data.movements) {
    const { productId, type, quantity, location, price } = movement;
    const balances = location === 'shop' ? shop : reserve;
    balances.set(productId, (balances.get(productId) ?? 0) + quantity);
    if (type === 'transfer') shop.set(productId, (shop.get(productId) ?? 0) - quantity);
    if (movement.day !== day || type !== 'sale') continue;
    const previous = sales.get(productId) ?? { units: 0, revenue: 0 };
    sales.set(productId, { units: previous.units - quantity, revenue: previous.revenue - quantity * price });
    units -= quantity;
    revenue -= quantity * price;
  }
  return { reserve, shop, sales, revenue, units };
}
