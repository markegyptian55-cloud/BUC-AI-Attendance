import { expect, test } from '@playwright/test';

test.describe('BUC Smart Campus E2E Production Verification', () => {
  test('serves core Edge AI models & WASM with proper MIME headers and PWA manifest', async ({ request }) => {
    const wasmRes = await request.get('/ort/ort-wasm-simd-threaded.wasm');
    expect(wasmRes.status()).toBe(200);
    expect(wasmRes.headers()['content-type']).toContain('application/wasm');

    const detRes = await request.get('/models/det_500m.onnx');
    expect(detRes.status()).toBe(200);
    expect(Number(detRes.headers()['content-length'])).toBeGreaterThan(2_000_000);

    const embRes = await request.get('/models/w600k_mbf.onnx');
    expect(embRes.status()).toBe(200);
    expect(Number(embRes.headers()['content-length'])).toBeGreaterThan(10_000_000);

    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    expect(await swRes.text()).toContain('CacheFirst');

    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
  });

  test('enforces unauthenticated RBAC redirects cleanly across all 4 portals', async ({ page }) => {
    for (const portal of ['/student', '/teacher', '/operator', '/admin']) {
      await page.goto(portal);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test('renders BUC warm-linen light theme, Google OAuth, and toggles EN <-> AR RTL without errors', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'BUC Smart Campus', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Continue with Google Account/i })).toBeVisible();

    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    // #F7F5EF = rgb(247, 245, 239)
    expect(bgColor).toBe('rgb(247, 245, 239)');

    // Toggle Arabic RTL mode
    await page.getByRole('button', { name: /العربية/i }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText(/تسجيل الدخول/).first()).toBeVisible();

    // Toggle back to English
    await page.getByRole('button', { name: /English/i }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    expect(consoleErrors).toEqual([]);
  });

  test('renders responsive login layout on mobile 390x844 without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/login');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);
  });
});
