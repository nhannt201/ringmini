import Redis from 'ioredis';
import { REDIS_HOST } from '@/config';

// export a singleton redis client or null when REDIS_HOST not set
const redisClient = REDIS_HOST ? new Redis(REDIS_HOST) : null;

export default redisClient;
export { redisClient };
