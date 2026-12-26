// The records the owner pages read from the API.
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export interface Product { _id: string; name: string; unit: string; price?: number | null; stockQty: number; lowStockThreshold: number; category?: string; image?: string | null }
export interface Bill { _id: string; invoiceNumber: string; customerId: string; customerName: string; total: number; balance: number; status: 'paid' | 'partly_paid' | 'unpaid'; date: string }
export interface Payment { _id: string; customerId: string; customerName: string; amount: number; receivedAt: string }

export const useProducts = () => useQuery({ queryKey: ['products'], queryFn: () => api<{ items: Product[] }>('/products?limit=1000') });
export const CATEGORIES = ['vegetables', 'staples', 'dairy', 'spices', 'cleaning', 'other'] as const;
export const isLow = (p: Product) => p.stockQty > 0 && p.stockQty <= p.lowStockThreshold;
/** Same letters after removing marks; the server search (navbar) also matches by sound. */
export const contains = (name: string, q: string) => name.toLowerCase().includes(q.trim().toLowerCase());
export const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'numeric' });
