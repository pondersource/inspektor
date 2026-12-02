import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { before, createFromCatalog, waitForSynced } from './test-utils';

// Copied into the pinned Atomic Server checkout by Inspektor CI.
// No mocked store, frame, RPC, or server responses.
test('Inspektor renders and inspects a real Atomic drive', async ({ page }) => {
  test.setTimeout(240_000);
  await before({ page });
  await createFromCatalog(page, 'App');
  const frame = page.frameLocator('iframe[title="App"]');
  await expect(frame.getByRole('button', { name: 'Add an item' })).toBeVisible({ timeout: 60_000 });
  await frame.getByRole('button', { name: 'Add an item' }).click();
  await expect(frame.getByRole('listitem')).toHaveCount(1, { timeout: 30_000 });
  await waitForSynced(page);

  const bundlePath = process.env.INSPEKTOR_BUNDLE;
  if (!bundlePath) throw new Error('INSPEKTOR_BUNDLE is required');
  const bundle = readFileSync(bundlePath, 'utf8');
  // Same source replacement mechanism as Atomic's apps.spec.ts.
  await page.evaluate(async (source) => {
    const store = window.store;
    const subject = new URL(location.href).searchParams.get('subject');
    if (!subject) throw new Error('Missing app subject');
    const app = await store.getResource(subject);
    for (const value of Object.values(app.getPropVals())) {
      if (typeof value !== 'string' || !value.includes(':')) continue;
      const child = await store.getResource(value).catch(() => undefined);
      if (!child) continue;
      const property = Object.entries(child.getPropVals()).find(
        ([, v]) => typeof v === 'string' && v.includes('export async function view'),
      )?.[0];
      if (!property) continue;
      await child.set(property, source);
      await child.save();
      return;
    }
    throw new Error('Could not find app entry point');
  }, bundle);
  await waitForSynced(page);
  await page.reload();
  await expect(frame.locator('#app-container.connected aside')).toBeVisible({ timeout: 90_000 });
  await expect(frame.locator('#remotestorage-widget')).toHaveCount(0);
  await expect(frame.getByRole('button', { name: 'Choose a resource' })).toBeVisible();
  await expect(frame.locator('.listing a').first()).toBeVisible({ timeout: 30_000 });

  // Exercise actual host-mediated picker, including cancellation.
  await frame.getByRole('button', { name: 'Choose a resource' }).click();
  const picker = page.getByRole('dialog');
  await expect(picker.getByRole('heading', { name: 'Choose a resource to inspect' })).toBeVisible();
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(picker).toHaveCount(0);
  await expect(frame.locator('#app-container.connected')).toBeVisible();
  await page.reload();
  await expect(frame.locator('#app-container.connected aside')).toBeVisible({ timeout: 90_000 });
  await expect(frame.locator('.listing a').first()).toBeVisible({ timeout: 30_000 });
});
