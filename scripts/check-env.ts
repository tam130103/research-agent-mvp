import 'dotenv/config';

const redisUrl = process.env.REDIS_URL || '';
const redisToken = process.env.REDIS_TOKEN || '';

console.log('REDIS_URL (first 30 chars):', redisUrl.slice(0, 30));
console.log('Contains "example":', redisUrl.includes('example'));
console.log('REDIS_TOKEN length:', redisToken.length);
