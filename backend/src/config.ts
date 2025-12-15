import dotenv from 'dotenv';

dotenv.config();

export const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;
export const DB_HOST = process.env.DB_HOST || 'pi4:3306';
export const DB_USER = process.env.DB_USER || 'ringmini';
export const DB_PASSWORD = process.env.DB_PASSWORD || 'ringmini@123';
export const DB_NAME = process.env.DB_NAME || 'ringmini';

export const QDRANT_HOST = process.env.QDRANT_HOST || 'http://pi4:6333';
export const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://pi4:11434';
export const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:3000';
export const REDIS_HOST = process.env.REDIS_HOST || '';
