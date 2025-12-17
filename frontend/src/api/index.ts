import axios from 'axios';

// Default to relative '/api' so Vite dev server proxy can forward requests during development.
const baseURL = import.meta.env.VITE_API_BASE || '/api';
const internalKey = (import.meta.env as any).VITE_INTERNAL_API_KEY || '';
const defaultHeaders: Record<string,string> = {};
if (internalKey) defaultHeaders['x-api-key'] = internalKey;

const api = axios.create({ baseURL, headers: Object.keys(defaultHeaders).length ? defaultHeaders : undefined });

export default api;
