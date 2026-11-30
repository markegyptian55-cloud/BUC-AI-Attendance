import { expect, test } from '@playwright/test';

test.describe('BUC Smart Campus E2E Production Verification', () => {
  test('serves core Edge AI models & WASM with proper MIME headers and PWA manifest', async ({ request }) => {
    const wasmRes = await request.get('/ort/ort-wasm-simd-threaded.wasm');
    expect(wasmRes.status()).toBe(200);
    expect(wasmRes.headers()['content-type']).toContain('application/wasm');

    const detRes = await request.get('/models/det_500m.onnx');
    expect(detRes.status()).toBe(200);
    expect((await detRes.body()).byteLength).toBeGreaterThan(2_000_000);

    const embRes = await request.get('/models/w600k_mbf.onnx');
    expect(embRes.status()).toBe(200);
    expect((await embRes.body()).byteLength).toBeGreaterThan(10_000_000);

    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    expect(await swRes.text()).toContain('CacheFirst');

    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);

    const cfgRes = await request.get('/api/login-config');
    expect(cfgRes.status()).toBe(200);
    const cfgJson = await cfgRes.json();
    expect(typeof cfgJson.googleEnabled).toBe('boolean');
    expect(typeof cfgJson.demoSandboxEnabled).toBe('boolean');
  });

  test('enforces unauthenticated RBAC redirects cleanly across all 4 portals', async ({ page }) => {
    for (const portal of ['/student', '/teacher', '/operator', '/admin']) {
      await page.goto(portal);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test('renders role-first login, dynamic role explorer, and 100% EN <-> AR RTL isolation', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { name: 'BUC Smart Campus', exact: true })).toBeVisible();

    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    // #F7F5EF = rgb(247, 245, 239)
    expect(bgColor).toBe('rgb(247, 245, 239)');

    // Role cards render above credentials and update the role details panel live
    await expect(page.getByTestId('role-card-student')).toBeVisible();
    await expect(page.getByTestId('role-card-teacher')).toBeVisible();
    await expect(page.getByTestId('role-card-operator')).toBeVisible();
    await expect(page.getByTestId('role-card-admin')).toBeVisible();

    await page.getByTestId('role-card-teacher').click();
    await expect(page.getByTestId('role-details-panel')).toContainText('/teacher');
    await expect(page.getByRole('button', { name: /Create Student Account/i })).toHaveCount(0);

    await page.getByTestId('role-card-admin').click();
    await expect(page.getByTestId('role-details-panel')).toContainText('/admin');

    await page.getByTestId('role-card-student').click();
    await expect(page.getByTestId('role-details-panel')).toContainText('/student');

    // Toggle Arabic RTL mode & verify zero leftover untranslated English prose blocks
    await page.getByRole('button', { name: /العربية/i }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText(/تسجيل الدخول/).first()).toBeVisible();
    await expect(
      page.getByText(/Campus Gate|Smart 60-Seat|Biometric Vectors|OR EMAIL|OR SIGN IN WITH EMAIL|Continue with Google Account/i)
    ).toHaveCount(0);

    // Toggle back to English cleanly
    await page.getByRole('button', { name: /English/i }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    expect(consoleErrors).toEqual([]);
  });

  test('renders balanced desktop & mobile layouts without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(desktopOverflow).toBe(false);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/login');
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(mobileOverflow).toBe(false);
  });
});
