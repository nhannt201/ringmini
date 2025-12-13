import axios from 'axios';

// Default to relative '/api' so Vite dev server proxy can forward requests during development.
const api = axios.create({ baseURL: import.meta.env.VITE_API_BASE || '/api' });

export default api;
