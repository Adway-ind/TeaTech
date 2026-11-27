import dotenv from 'dotenv';

dotenv.config({ quiet: true });

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    name: process.env.DB_NAME || 'teatech',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    timezone: process.env.DB_TIMEZONE || '+05:30',
  },
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  publicAppUrl: (process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, ''),
  razorpay: {
    keyId: (process.env.RAZORPAY_KEY_ID || '').trim(),
    keySecret: (process.env.RAZORPAY_KEY_SECRET || '').trim(),
    webhookSecret: (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
  },
};
env.razorpay.configured = !!(env.razorpay.keyId && env.razorpay.keySecret);
env.razorpay.testMode = env.razorpay.keyId.startsWith('rzp_test_');

if (!env.jwtSecret || env.jwtSecret.length < 16 || env.jwtSecret === 'replace-with-a-long-random-string') {
  console.error('\n[config] JWT_SECRET is missing or still the example value.');
  console.error('         Set a long random JWT_SECRET (16+ characters) in server/.env\n');
  process.exit(1);
}

if (!/^\w+$/.test(env.db.name)) {
  console.error('[config] DB_NAME may only contain letters, numbers and underscores.');
  process.exit(1);
}
