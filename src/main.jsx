import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { labels, summarize } from './stock.js';
import './style.css';

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const numbers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });
const money = cents => euros.format(cents / 100);
const tabs = ['Stock', 'Réception', 'Sortie boutique', 'Ventes', 'Historique'];
const collator = new Intl.Collator('fr', { sensitivity: 'base' });
const timeLabel = new Intl.DateTimeFormat('fr-FR', { timeStyle: 'short', timeZone: 'Europe/Paris' });

function formatQuantity(value, product) {
  const unit = product?.unit ?? 'pièce';
  return numbers.format(value / (unit === 'pièce' ? 1 : 1000)) + ' ' + unit;
}

async function request(body) {
  const response = await fetch('/api/stock', body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : { cache: 'no-store' });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Le serveur n’a pas traité la demande.');
  return result;
}

function App() {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('Stock');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const retry = useRef(null);

  async function refresh() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      setData(await request());
      setMessage(null);
    } catch (error) {
      setMessage({ error: true, text: error.message });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  async function save(action, payload, text) {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    const signature = JSON.stringify({ action, payload });
    try {
      if (retry.current?.signature !== signature) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        const token = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
        retry.current = { signature, token };
      }
      setData(await request({ action, payload, token: retry.current.token }));
      retry.current = null;
      setMessage({ text });
      return true;
    } catch (error) {
      setMessage({ error: true, text: 'Saisie non confirmée. ' + error.message });
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const products = data ? [...data.products].sort((a, b) => collator.compare(a.name, b.name)) : [];
  const summary = data && summarize(data, data.today);
  return <>
    <header className="site-header"><div className="shell header-inner">
      <div className="brand"><span className="brand-icon" aria-hidden="true">✦</span><span>Le Fournil<small>Gestion de stock</small></span></div>
      <nav aria-label="Navigation principale">{tabs.map(item =>
        <button key={item} disabled={busy} aria-current={tab === item ? 'page' : undefined}
          onClick={() => { setTab(item); setMessage(null); }}>{item}</button>
      )}</nav>
    </div></header>
    <main className="shell">
      <div className="heading"><h1>{tab}</h1><button disabled={busy} onClick={refresh}>Actualiser</button></div>
      {message && <p className={message.error ? 'notice error' : 'notice'} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      {!data && busy && <p role="status">Chargement du stock…</p>}
      {data && <fieldset className="screen" disabled={busy}>
        {tab === 'Stock' && <Stock products={products} summary={summary} save={save} />}
        {tab === 'Réception' && <Batch key="receipt" action="reception" products={products} summary={summary} save={save} day={data.today} />}
        {tab === 'Sortie boutique' && <Batch key="transfer" action="transfer" products={products} summary={summary} save={save} day={data.today} />}
        {tab === 'Ventes' && <Batch key={'sales-' + data.today} action="sale" products={products.filter(product => product.price !== null)}
          summary={summary} save={save} day={data.today} />}
        {tab === 'Historique' && <History data={data} />}
      </fieldset>}
    </main>
  </>;
}

function Search({ value, setValue }) {
  return <input type="search" aria-label="Rechercher un article" placeholder="Rechercher un article" value={value}
    onChange={event => setValue(event.target.value)} />;
}

function matches(product, search) {
  const normalize = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  return normalize(product.name).includes(normalize(search.trim()));
}

function Stock({ products, summary, save }) {
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(null);
  const visible = products.filter(product => matches(product, search));
  return <section className="panel">
    <div className="toolbar">
      <Search value={search} setValue={setSearch} />
      <button onClick={() => setForm({ action: 'product' })}>Ajouter un article</button>
    </div>
    {form && <StockForm key={form.action + (form.product?.id ?? '')} form={form} save={save} close={() => setForm(null)} />}
    <div className="table-wrap"><table>
      <thead><tr><th>Article</th><th>Réserve</th><th>Boutique</th><th>Prix de vente</th><th>Actions</th></tr></thead>
      <tbody>{visible.map(product => <tr key={product.id}>
        <th scope="row">{product.name}</th>
        <td>{formatQuantity(summary.reserve.get(product.id) ?? 0, product)}</td>
        <td>{formatQuantity(summary.shop.get(product.id) ?? 0, product)}</td>
        <td>{product.price === null ? '—' : money(product.price)}</td>
        <td><div className="row-actions">
          <button onClick={() => setForm({ action: 'inventory', product })}>Ajuster</button>
          {product.unit === 'pièce' && <button onClick={() => setForm({ action: 'price', product })}>Prix</button>}
        </div></td>
      </tr>)}</tbody>
    </table></div>
    {!visible.length && <p className="empty">Aucun article trouvé.</p>}
  </section>;
}

function StockForm({ form, save, close }) {
  const { action, product } = form;
  return <form className="inline-form" onSubmit={async event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (await save(action, { ...fields, productId: product?.id }, 'Article ou stock mis à jour.')) close();
  }}>
    {product && <strong>{product.name}</strong>}
    {action === 'product' && <>
      <label>Nom<input name="name" required maxLength={100} /></label>
      <label>Unité<select name="unit"><option value="pièce">Pièce</option><option value="kg">Kg</option><option value="L">Litre</option></select></label>
    </>}
    {action === 'price' && <label>Prix en euros par pièce<input name="price" inputMode="decimal"
      placeholder="Sans prix si vide" defaultValue={product.price === null ? '' : (product.price / 100).toFixed(2)} /></label>}
    {action === 'inventory' && <>
      <label>Emplacement<select name="location"><option value="reserve">Réserve</option><option value="shop">Boutique</option></select></label>
      <label>Opération<select name="type"><option value="adjustment">Fixer le stock compté</option><option value="entry">Ajouter au stock</option><option value="loss">Déclarer une perte</option></select></label>
      <label>Quantité ({product.unit})<input name="quantity" inputMode={product.unit === 'pièce' ? 'numeric' : 'decimal'} required /></label>
    </>}
    <button className="primary">Enregistrer</button><button type="button" onClick={close}>Annuler</button>
  </form>;
}

const batchLabels = {
  reception: ['Quantité reçue', 'Valider la réception', 'Réception enregistrée.'],
  transfer: ['Quantité à sortir', 'Valider la sortie', 'Sortie vers la boutique enregistrée.'],
  sale: ['Quantité vendue', 'Valider les ventes', 'Ventes enregistrées.'],
};

function Batch({ action, products, summary, save, day }) {
  const [search, setSearch] = useState('');
  const [values, setValues] = useState({});
  const [reference, setReference] = useState('');
  const [mode, setMode] = useState('additional');
  const [label, submit, success] = batchLabels[action];
  const sale = action === 'sale';
  const visible = products.filter(product => matches(product, search));
  const filled = Object.values(values).filter(Boolean).length;
  if (!products.length && sale) return <p className="panel empty">Renseigne le prix de vente d’un article dans Stock, puis transfère-le en boutique.</p>;

  return <form className="panel" onSubmit={async event => {
    event.preventDefault();
    if (await save(action, { values, reference, mode, day }, success)) {
      setValues({});
      setReference('');
    }
  }}>
    <div className="toolbar">
      <Search value={search} setValue={setSearch} />
      {action === 'reception' && <label>Référence du bon (facultative)<input maxLength={80}
        value={reference} onChange={event => setReference(event.target.value)} /></label>}
      {sale && <label>Mode de saisie<select value={mode} onChange={event => { setMode(event.target.value); setValues({}); }}>
        <option value="additional">Au fil du service</option><option value="total">Total de la journée</option>
      </select></label>}
    </div>
    {action === 'reception' && <p className="form-help">Saisis directement les pièces, kilos ou litres reçus. Deux colis de 5 kg donnent 10 kg.</p>}
    {sale && mode === 'total' && <p className="form-help">Les ventes déjà enregistrées aujourd’hui sont déduites du total saisi.</p>}
    <div className="table-wrap"><table>
      <thead><tr><th>Article</th><th>{sale ? 'En boutique' : 'En réserve'}</th>
        {sale && <><th>Prix</th><th>Déjà vendu</th></>}<th>{sale && mode === 'total' ? 'Total vendu' : label}</th></tr></thead>
      <tbody>{visible.map(product => <tr key={product.id}>
        <th scope="row">{product.name}</th>
        <td>{formatQuantity((sale ? summary.shop : summary.reserve).get(product.id) ?? 0, product)}</td>
        {sale && <><td>{money(product.price)}</td><td>{summary.sales.get(product.id)?.units ?? 0}</td></>}
        <td><input className="quantity" inputMode={product.unit === 'pièce' ? 'numeric' : 'decimal'}
          aria-label={label + ' — ' + product.name + ' (' + product.unit + ')'}
          value={values[product.id] ?? ''} onChange={event => setValues({ ...values, [product.id]: event.target.value })} /> {product.unit}</td>
      </tr>)}</tbody>
    </table></div>
    {!visible.length && <p className="empty">Aucun article trouvé.</p>}
    <div className="toolbar sales-footer"><span>{filled} article(s) saisi(s)</span><button className="primary" disabled={!filled}>{submit}</button></div>
  </form>;
}

function History({ data }) {
  const [selected, setSelected] = useState('');
  const day = selected || data.today;
  const { sales, revenue, units } = summarize(data, day);
  const products = new Map(data.products.map(product => [product.id, product]));
  const movements = data.movements.filter(movement => movement.day === day).reverse();
  return <>
    <div className="report-date"><label>Journée<input type="date" value={day} max={data.today} onChange={event => setSelected(event.target.value)} /></label></div>
    <div className="metrics"><div className="metric"><span>Chiffre d’affaires</span><strong>{money(revenue)}</strong></div>
      <div className="metric"><span>Pièces vendues</span><strong>{units}</strong></div></div>
    {sales.size > 0 && <section className="panel">
      <div className="toolbar"><h2>Ventes par article</h2></div>
      <div className="table-wrap"><table><thead><tr><th>Article</th><th>Pièces vendues</th><th>Chiffre d’affaires</th></tr></thead>
        <tbody>{[...sales].map(([id, sale]) => <tr key={id}><th scope="row">{products.get(id)?.name}</th>
          <td>{sale.units}</td><td>{money(sale.revenue)}</td></tr>)}</tbody></table></div>
    </section>}
    <section className="panel"><div className="toolbar"><h2>Mouvements du jour</h2></div>
      {!movements.length ? <p className="empty">Aucun mouvement pour cette journée.</p> :
        <div className="table-wrap"><table><thead><tr><th>Heure</th><th>Article</th><th>Opération</th><th>Emplacement</th><th>Quantité</th><th>Bon</th></tr></thead>
          <tbody>{movements.map((item, index) => <tr key={index}><td>{timeLabel.format(new Date(item.time))}</td>
            <th scope="row">{products.get(item.productId)?.name}</th><td>{labels[item.type]}</td>
            <td>{item.type === 'transfer' ? 'Réserve → Boutique' : item.location === 'shop' ? 'Boutique' : 'Réserve'}</td>
            <td>{item.quantity > 0 ? '+' : ''}{formatQuantity(item.quantity, products.get(item.productId))}</td>
            <td>{item.reference || '—'}</td></tr>)}</tbody></table></div>}
    </section>
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
