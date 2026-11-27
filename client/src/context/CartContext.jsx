import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { isWeight, measureOf, priceUnitOf, weightPrice } from '../utils/format.js';
import { readJson, writeJson } from '../utils/session.js';

const KEY = 'teatech.cart';
const CartContext = createContext(null);

// Same product with different instructions (or a different weight) stays a separate line.
const lineKey = (productId, notes, grams) => `${productId}|${(notes || '').trim().toLowerCase()}|${grams || ''}`;

/** Line total: price × quantity, or price-per-unit × amount for weight / volume items. */
export const lineTotal = (l) => (l.grams ? weightPrice(l.price, l.grams, l.priceUnit || 'KG') : l.price * l.quantity);

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => readJson(KEY, []));

  useEffect(() => writeJson(KEY, items), [items]);

  /** grams: for items sold by weight (then quantity is always 1). */
  const add = useCallback((product, quantity = 1, notes = '', grams = null) => {
    const key = lineKey(product.id, notes, grams);
    setItems((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing && !grams) {
        return prev.map((i) => (i.key === key ? { ...i, quantity: Math.min(50, i.quantity + quantity) } : i));
      }
      if (existing && grams) return prev; // same weight already in the cart
      return [
        ...prev,
        {
          key,
          productId: product.id,
          name: product.name,
          price: Number(product.price),
          image: product.image,
          quantity: grams ? 1 : Math.min(50, quantity),
          // `grams` holds the amount: grams for weight items, ml for volume items
          grams: grams || null,
          measure: grams ? measureOf(product) : null,
          priceUnit: grams ? priceUnitOf(product) : null,
          ownRate: product.gstRate ?? null, // packaged item: own GST, MRP includes it
          notes: notes.trim(),
        },
      ];
    });
  }, []);

  const setQuantity = useCallback((key, quantity) => {
    setItems((prev) =>
      quantity <= 0 ? prev.filter((i) => i.key !== key) : prev.map((i) => (i.key === key ? { ...i, quantity: i.grams ? 1 : Math.min(50, quantity) } : i)),
    );
  }, []);

  const remove = useCallback((key) => setItems((prev) => prev.filter((i) => i.key !== key)), []);
  const removeProducts = useCallback((ids) => setItems((prev) => prev.filter((i) => !ids.includes(i.productId))), []);
  const clear = useCallback(() => setItems([]), []);

  /** Keep names/prices in step with the live menu; drop items that left the menu or changed how they're sold. */
  const syncWithMenu = useCallback((products) => {
    const byId = new Map(products.map((p) => [p.id, p]));
    setItems((prev) => {
      const next = prev
        .filter((i) => byId.has(i.productId) && !!i.grams === isWeight(byId.get(i.productId)))
        .map((i) => {
          const p = byId.get(i.productId);
          return { ...i, name: p.name, price: Number(p.price), image: p.image, ownRate: p.gstRate ?? null, ...(i.grams && { measure: measureOf(p), priceUnit: priceUnitOf(p) }) };
        });
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, []);

  const value = useMemo(() => {
    const count = items.reduce((s, i) => s + i.quantity, 0);
    const subtotal = items.reduce((s, i) => s + lineTotal(i), 0);
    // for the tax preview: each line's amount and own GST rate
    const taxLines = items.map((i) => ({ amount: lineTotal(i), taxable: true, ownRate: i.ownRate ?? null }));
    const quantityOf = (productId) => items.filter((i) => i.productId === productId).reduce((s, i) => s + i.quantity, 0);
    return { items, count, subtotal, taxLines, add, setQuantity, remove, removeProducts, clear, syncWithMenu, quantityOf, lineKey };
  }, [items, add, setQuantity, remove, removeProducts, clear, syncWithMenu]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export const useCart = () => useContext(CartContext);
