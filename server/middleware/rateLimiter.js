import rateLimit from 'express-rate-limit';
import { readSession } from './auth.js';

const base = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
};

// Customers in one café usually share one Wi-Fi IP, so the general limit is generous.
export const apiLimiter = rateLimit({ ...base, windowMs: 60_000, limit: 1200 });

export const loginLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60_000,
  limit: 20,
  skipSuccessfulRequests: true,
  message: { error: 'Too many login attempts. Please try again in 15 minutes.' },
});

// Per customer device rather than per IP, for the same shared Wi-Fi reason.
export const orderLimiter = rateLimit({
  ...base,
  windowMs: 5 * 60_000,
  limit: 15,
  keyGenerator: (req) => `session:${readSession(req) || 'none'}`,
  message: { error: 'You have placed a lot of orders very quickly. Please wait a few minutes or ask a staff member.' },
});
