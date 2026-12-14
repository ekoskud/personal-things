import { test as base, expect, type BrowserContext } from '@playwright/test';

/** A response that is allowed to fail, e.g. the "who am I" probe before login. */
export interface AllowedFailure {
  url: RegExp;
  status: number;
}

// 401s every app produces on a visit without a session: they are how the client learns it is locked.
const DEFAULT_ALLOWED: AllowedFailure[] = [
  { url: /\/balance\/api\/me$/, status: 401 },
  { url: /\/kartu\/api\/data$/, status: 401 },
];

/**
 * Collects console errors, uncaught page errors, failed requests and 4xx/5xx responses for every page of the
 * test's browser context, and fails the test at the end if any of them was not explicitly allowed.
 */
export class NetGuard {
  private allowed: AllowedFailure[] = [...DEFAULT_ALLOWED];
  private seenAllowedUrls = new Set<string>();
  readonly issues: string[] = [];

  /** Allow `status` for URLs matching `url` for the rest of the test (e.g. a deliberate wrong PIN). */
  allow(url: RegExp, status: number) {
    this.allowed.push({ url, status });
  }

  private isAllowed(url: string, status: number) {
    return this.allowed.some((a) => a.status === status && a.url.test(url));
  }

  attach(context: BrowserContext) {
    context.on('response', (res) => {
      const status = res.status();
      if (status < 400) return;
      const url = res.url();
      if (this.isAllowed(url, status)) {
        this.seenAllowedUrls.add(url);
        return;
      }
      this.issues.push(`HTTP ${status} ${res.request().method()} ${url}`);
    });
    context.on('requestfailed', (req) => {
      const error = req.failure()?.errorText ?? 'unknown';
      // Requests cancelled by a navigation (or by the page) are not failures of the stack.
      if (error.includes('ERR_ABORTED') || error.includes('NS_BINDING_ABORTED')) return;
      this.issues.push(`request failed (${error}) ${req.method()} ${req.url()}`);
    });
    context.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const text = msg.text();
      // Chromium logs every 4xx/5xx as "Failed to load resource"; those are judged by the response handler above.
      if (/^Failed to load resource: the server responded with a status of \d+/.test(text)) {
        const status = Number(/status of (\d+)/.exec(text)?.[1]);
        const url = msg.location().url;
        if (this.isAllowed(url, status) || this.seenAllowedUrls.has(url)) return;
      }
      this.issues.push(`console error: ${text} (${msg.location().url})`);
    });
    context.on('weberror', (err) => {
      this.issues.push(`page error: ${err.error().message}`);
    });
  }
}

export const test = base.extend<{ net: NetGuard }>({
  net: [
    async ({ context }, use) => {
      const guard = new NetGuard();
      guard.attach(context);
      await use(guard);
      expect(guard.issues, 'no console errors or failed requests').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
