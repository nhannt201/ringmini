import Redis from 'ioredis';
import { REDIS_HOST } from '@/config';

// export a singleton redis client or null when REDIS_HOST not set
let redisClient: Redis.Redis | null = null;
if (REDIS_HOST) {
	try {
		console.log('Redis: creating client for', REDIS_HOST);
		redisClient = new Redis(REDIS_HOST);
		// attach simple listeners for visibility
		redisClient.on('connect', () => { try { console.log('Redis: connect event') } catch {} });
		redisClient.on('ready', () => { try { console.log('Redis: ready event') } catch {} });
		redisClient.on('error', (err: any) => { try { console.error('Redis: error', String(err)) } catch {} });
		redisClient.on('end', () => { try { console.log('Redis: connection ended') } catch {} });
	} catch (e) {
		try { console.error('Redis: client creation failed', String(e)) } catch {}
		redisClient = null;
	}
} else {
	console.log('Redis: REDIS_HOST not configured');
}

export default redisClient;
export { redisClient };
