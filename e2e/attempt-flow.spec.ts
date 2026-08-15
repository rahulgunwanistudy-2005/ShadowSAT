import { test, expect, type Page } from '@playwright/test';

/** Answer whatever question is on screen and advance; works for MCQ and grid-in. */
async function answerAndAdvance(page: Page, last: boolean): Promise<void> {
  const gridIn = page.getByPlaceholder('Enter your answer');
  if (await gridIn.isVisible().catch(() => false)) {
    await gridIn.fill('7');
  } else {
    await page.locator('button.choice').first().click();
  }
  await page.getByRole('button', { name: last ? 'Finish module' : 'Submit & Next ›' }).click();
}

test('real attempt produces a twin and an honest decision, and persists across reload', async ({
  page,
}) => {
  await page.goto('/');
  // Fresh learner every run.
  await page
    .getByRole('button', { name: 'Reset local learner' })
    .click()
    .catch(() => {});
  await page.getByRole('button', { name: /baseline module|another timed module/ }).click();

  // 8-question baseline module.
  for (let i = 0; i < 8; i++) {
    await expect(page.getByText(`Question ${i + 1} / 8`)).toBeVisible();
    await answerAndAdvance(page, i === 7);
  }

  // Engine ran: Shadow + decision rendered.
  await expect(page.getByRole('heading', { name: 'Shadow — behavioral twin' })).toBeVisible();
  await expect(
    page.getByText(/COLLECT_MORE_EVIDENCE|KEEP_POLICY|SWITCH_POLICY/).first(),
  ).toBeVisible();
  await expect(page.getByText(/observed/i).first()).toContainText('1 timed attempt');

  // Persistence: state survives a full reload.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Shadow — behavioral twin' })).toBeVisible();
  await expect(page.getByText(/observed/i).first()).toContainText('1 timed attempt');
});

test('accessibility smoke: landmarks and named controls', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'ShadowSAT' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /baseline module|another timed module/ }),
  ).toBeVisible();
});
