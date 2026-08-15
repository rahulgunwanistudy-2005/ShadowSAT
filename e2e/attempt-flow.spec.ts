import { test, expect, type Page } from '@playwright/test';

/** Answer whatever question is on screen and advance; works for MCQ and grid-in. */
async function answerAndAdvance(page: Page, last: boolean): Promise<void> {
  const gridIn = page.getByPlaceholder('Type your answer');
  if (await gridIn.isVisible().catch(() => false)) {
    await gridIn.fill('7');
  } else {
    await page.locator('button.choice').first().click();
  }
  await page.getByRole('button', { name: last ? 'Finish module' : /Submit & next/ }).click();
}

test('real attempt produces a twin, and state persists across reload', async ({ page }) => {
  await page.goto('/');
  // Fresh learner every run.
  await page.getByRole('button', { name: 'New learner' }).click();
  await page.getByRole('button', { name: /baseline module|another timed module/ }).click();

  // 8-question baseline module.
  for (let i = 0; i < 8; i++) {
    await expect(page.locator('.progress-dots')).toBeVisible();
    await answerAndAdvance(page, i === 7);
  }

  // Engine ran → routed to the Shadow twin screen.
  await expect(page.getByRole('heading', { name: 'Shadow', exact: true })).toBeVisible({
    timeout: 20_000,
  });

  // Persistence: state survives a full reload (returns to dashboard).
  await page.reload();
  await expect(page.getByText('ShadowSAT').first()).toBeVisible();
  await expect(page.getByText('Timed attempts')).toBeVisible();
});

test('accessibility smoke: landmarks and named controls', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('ShadowSAT').first()).toBeVisible();
  await expect(
    page.getByRole('button', { name: /baseline module|another timed module/ }),
  ).toBeVisible();
});
