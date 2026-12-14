import { test, expect } from './support/fixtures';

for (const prefix of ['/balance', '/kartu', '/garasi']) {
  test(`${prefix} redirects (308) to ${prefix}/`, async ({ request }) => {
    const res = await request.get(prefix, { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    expect(new URL(res.headers()['location'], 'http://x').pathname).toBe(`${prefix}/`);
  });
}
