import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;
export const DB_HOST = process.env.DB_HOST || 'pi4:3306';
export const DB_USER = process.env.DB_USER || 'ringmini';
export const DB_PASSWORD = process.env.DB_PASSWORD || 'ringmini@123';
export const DB_NAME = process.env.DB_NAME || 'ringmini';

export const QDRANT_HOST = process.env.QDRANT_HOST || 'http://pi4:6333';
export const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://pi4:11434';
// Restrict default CORS to frontend dev server (Vite default 5173). Override with CORS_ORIGIN env in production.
export const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173';
export const SEMANTIC_HOST = process.env.SEMANTIC_HOST || 'http://localhost:8082';
// public chat cache configuration
export const PUBLIC_CHAT_CACHE_TTL_SECONDS = process.env.PUBLIC_CHAT_CACHE_TTL_SECONDS ? Number(process.env.PUBLIC_CHAT_CACHE_TTL_SECONDS) : 24 * 60 * 60; // default 24 hours
export const PUBLIC_CHAT_CACHE_CHUNK_SIZE = process.env.PUBLIC_CHAT_CACHE_CHUNK_SIZE ? Number(process.env.PUBLIC_CHAT_CACHE_CHUNK_SIZE) : 256;
export const PUBLIC_CHAT_CACHE_CHUNK_DELAY_MS = process.env.PUBLIC_CHAT_CACHE_CHUNK_DELAY_MS ? Number(process.env.PUBLIC_CHAT_CACHE_CHUNK_DELAY_MS) : 15;
// minimum similarity score required to accept a qdrant cache hit (strictly greater)
export const PUBLIC_CHAT_CACHE_MIN_SCORE = process.env.PUBLIC_CHAT_CACHE_MIN_SCORE ? Number(process.env.PUBLIC_CHAT_CACHE_MIN_SCORE) : 0.8;
// default fallback to local pi4:6379 when not configured
const _rawRedis = process.env.REDIS_HOST || 'pi4:6379';
export const REDIS_HOST = (() => {
	if (!_rawRedis) return '';
	// already a redis URL
	if (_rawRedis.startsWith('redis://') || _rawRedis.startsWith('rediss://')) return _rawRedis;
	// convert http(s)://host:port to redis://host:port (or rediss:// for https)
	if (_rawRedis.startsWith('http://')) return 'redis://' + _rawRedis.replace(/^http:\/\//, '');
	if (_rawRedis.startsWith('https://')) return 'redis://' + _rawRedis.replace(/^https:\/\//, '');
	// assume host:port or other valid ioredis DSN
	// if looks like host:port with no scheme, prefix with redis://
	if (/^[^:\/\s]+:\d+$/.test(_rawRedis)) return 'redis://' + _rawRedis;
	return _rawRedis;
})();
