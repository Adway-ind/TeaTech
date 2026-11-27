import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { connectDatabase, explainDbError } from './config/database.js';
import './models/index.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { apiLimiter } from './middleware/rateLimiter.js';
import { UPLOAD_DIR } from './middleware/upload.js';
import routes from './routes/index.js';
import { ensureDefaultSeasons } from './services/seasonService.js';
import { handleWebhook, startPaymentLinkWatcher } from './services/razorpayService.js';
import { getSettings } from './services/settingsService.js';
import { initSocket } from './sockets/orderSocket.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

// The Vite dev server proxies requests, so trust X-Forwarded-For from localhost only.
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'connect-src': ["'self'", 'ws:', 'wss:', 'https://*.razorpay.com'],
        // Razorpay Checkout script + its payment window
        'script-src': ["'self'", 'https://checkout.razorpay.com'],
        'frame-src': ['https://api.razorpay.com', 'https://checkout.razorpay.com'],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
      },
    },
  }),
);
app.use(cors({ origin: env.clientUrls }));

// Razorpay webhook needs the exact raw body to check its signature, so it is
// registered before the JSON parser.
app.post('/api/payments/razorpay/webhook', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res, next) => {
  try {
    await handleWebhook(req.body, req.headers['x-razorpay-signature']);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.use(express.json({ limit: '100kb' }));

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', index: false }));
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api', apiLimiter, routes);

// In production, serve the built React app from the same server.
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist, { index: false }));
  app.get(/^\/(?!api\/|uploads\/|socket\.io\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use(notFound);
app.use(errorHandler);

const server = http.createServer(app);
initSocket(server);

async function start() {
  try {
    await connectDatabase();
    await getSettings();
    await ensureDefaultSeasons();
  } catch (err) {
    console.error('\n[database] Could not start:', explainDbError(err), '\n');
    process.exit(1);
  }
  server.listen(env.port, '0.0.0.0', () => {
    console.log(`Teatech API running on http://localhost:${env.port}`);
    // Marks bills paid when their QR payment link is paid (no webhook needed).
    startPaymentLinkWatcher();
  });
}

start();
