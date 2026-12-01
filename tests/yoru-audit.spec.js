// @ts-check
import { test, expect } from '@playwright/test';

test.describe('YORU DISTRICT // E2E, UX & AppSec Audit', () => {

  test('1. Boot Sequence: CSP activa, WebGL operativo y cero errores en consola', async ({ page }) => {
    /** @type {string[]} */
    const runtimeErrors = [];
    /** @type {string[]} */
    const cspViolations = [];

    page.on('pageerror', (err) => runtimeErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && msg.text().includes('Content Security Policy')) {
        cspViolations.push(msg.text());
      }
    });

    await page.goto('/');

    // Verifica declaración de Content-Security-Policy
    const cspMeta = page.locator('meta[http-equiv="Content-Security-Policy"]');
    await expect(cspMeta).toHaveCount(1);

    // Verifica que Three.js haya montado el canvas WebGL
    const webglCanvas = page.locator('#webgl-container canvas');
    await expect(webglCanvas).toBeVisible();

    expect(cspViolations).toEqual([]);
    expect(runtimeErrors).toEqual([]);
  });

  test('2. Sincronización de Estado: Home -> Catálogo y Tactical Facet HUD', async ({ page }) => {
    await page.goto('/');

    await page.locator('[data-filter-category="Footwear"]').click();
    await expect(page.locator('#view-catalog')).toBeVisible();

    await expect(page.locator('#catalog-filter-label')).toHaveText('FOOTWEAR');
    const footwearChip = page.locator('[data-catalog-filter="Footwear"]');
    await expect(footwearChip).toHaveAttribute('aria-pressed', 'true');
    await expect(footwearChip).toHaveClass(/is-active/);

    const tshirtsChip = page.locator('[data-catalog-filter="T-Shirts"]');
    await tshirtsChip.click();
    await expect(tshirtsChip).toHaveAttribute('aria-pressed', 'true');
    await expect(footwearChip).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#catalog-filter-label')).toHaveText('T-SHIRTS');

    const allChip = page.locator('[data-catalog-filter=""]');
    await allChip.click();
    await expect(allChip).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#catalog-count-telemetry')).toHaveText(/^\d{2,}$/);
  });

  test('3. Navegación Responsiva: Drawer móvil vs. Navbar Desktop', async ({ page, isMobile }) => {
    await page.goto('/');

    const mobileToggle = page.locator('#mobile-menu-toggle');
    const mobileDrawer = page.locator('#mobile-menu-drawer');

    if (isMobile) {
      await expect(mobileToggle).toBeVisible();
      await expect(mobileToggle).toHaveAttribute('aria-expanded', 'false');

      await mobileToggle.click();
      await expect(mobileDrawer).toBeVisible();
      await expect(mobileToggle).toHaveAttribute('aria-expanded', 'true');

      await mobileDrawer.locator('[data-route="view-lookbook"]').click();
      await expect(mobileDrawer).toBeHidden();
      await expect(page.locator('#view-lookbook')).toBeVisible();
    } else {
      await expect(mobileToggle).toBeHidden();
      await page.locator('header nav [data-route="view-lookbook"]').click();
      await expect(page.locator('#view-lookbook')).toBeVisible();
    }
  });

  test('4. Flujo E-Commerce: Modal de Inspección Táctica y Carrito', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-route="view-catalog"]').first().click();

    const firstCard = page.locator('#full-catalog-grid .product-card').first();

    if (await firstCard.count() > 0) {
      await expect(page.locator('#cart-badge')).toHaveText('0');

      await firstCard.click();
      const productModal = page.locator('#sys-modal-product');
      await expect(productModal).toBeVisible();

      await page.locator('#modal-btn-add').click();
      await expect(productModal).toBeHidden();
      await expect(page.locator('#cart-panel')).toHaveClass(/open/);
      await expect(page.locator('#cart-badge')).toHaveText('1');
    }
  });

  test('5. AppSec Smoke Test: Sanitización XSS en búsqueda y aislamiento RBAC en UI', async ({ page, isMobile }) => {
    let alertTriggered = false;
    page.on('dialog', () => { alertTriggered = true; });

    await page.goto('/');

    await expect(page.locator('#admin-nav-btn')).toBeHidden();

    const xssPayload = '"><img src=x onerror=alert("XSS")><svg/onload=alert(1)>';

    if (isMobile) {
      await page.locator('#mobile-menu-toggle').click();
      await page.locator('#mobile-search').fill(xssPayload);
    } else {
      await page.locator('#global-search').fill(xssPayload);
    }

    const catalogGrid = page.locator('#full-catalog-grid');
    await expect(catalogGrid).toBeVisible();

    await expect(catalogGrid).toContainText('ALERT("XSS")');
    await expect(catalogGrid.locator('img[src="x"]')).toHaveCount(0);
    expect(alertTriggered).toBe(false);
  });

});