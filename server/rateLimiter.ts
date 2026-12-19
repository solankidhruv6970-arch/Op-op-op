import type { Request, Response, NextFunction } from "express";

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  message?: string;
  nowFn?: () => number;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

export class SlidingWindowLimiter {
  private buckets = new Map<string, BucketEntry>();
  private windowMs: number;
  private maxRequests: number;
  private nowFn: () => number;

  constructor(options: RateLimiterOptions) {
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
    this.nowFn = options.nowFn || (() => Date.now());
  }

  public check(key: string): {
    allowed: boolean;
    limit: number;
    remaining: number;
    resetAt: number;
    retryAfterSec: number;
  } {
    const now = this.nowFn();

    // Opportunistic cleanup to keep map bounded
    if (this.buckets.size > 2000) {
      for (const [k, entry] of this.buckets.entries()) {
        if (entry.resetAt <= now) {
          this.buckets.delete(k);
        }
      }
    }

    let entry = this.buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + this.windowMs };
      this.buckets.set(key, entry);
    }

    entry.count += 1;
    const allowed = entry.count <= this.maxRequests;
    const remaining = Math.max(0, this.maxRequests - entry.count);
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    return {
      allowed,
      limit: this.maxRequests,
      remaining,
      resetAt: entry.resetAt,
      retryAfterSec,
    };
  }
}

export function createRateLimitMiddleware(options: RateLimiterOptions) {
  const limiter = new SlidingWindowLimiter(options);

  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "OPTIONS") {
      next();
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    const result = limiter.check(clientIp);

    res.setHeader("RateLimit-Limit", String(result.limit));
    res.setHeader("RateLimit-Remaining", String(result.remaining));
    res.setHeader("RateLimit-Reset", String(Math.ceil(result.resetAt / 1000)));

    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSec));
      res.status(429).json({
        error: options.message || "Too many requests. Please wait a moment and try again.",
        retryAfterSec: result.retryAfterSec,
      });
      return;
    }

    next();
  };
}
