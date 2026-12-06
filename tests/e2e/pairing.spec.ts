import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const PASSWORD = 'password123';
const VIEWPORT = { width: 430, height: 932 };

async function newContext(browser: Browser, baseURL: string): Promise<BrowserContext> {
  return browser.newContext({ baseURL, viewport: VIEWPORT });
}

/** The tab announces an unread count inside its accessible name once a message arrives. */
function conversationTab(page: Page) {
  return page.getByRole('button', { name: /^Conversation(?:, \d+ unread)?$/ });
}

async function register(page: Page, name: string, email: string): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'New here?' }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create an account' }).click();
  // The heading is also the register form's title, so wait for the onboarding
  // screen itself: its home form only renders once the session is established.
  await expect(page.getByRole('button', { name: 'Create our home' })).toBeVisible();
}

async function createHome(page: Page, homeName: string): Promise<void> {
  await page.getByLabel('Name of our home').fill(homeName);
  await page.getByRole('button', { name: 'Create our home' }).click();
  await expect(page.getByRole('button', { name: 'Create your character' })).toBeVisible();
  await page.getByRole('button', { name: 'Create your character' }).click();
  await expect(page.getByTestId('scene')).toBeVisible();
  await expect(page.locator('.scene-canvas canvas')).toBeVisible();
}

async function joinHome(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Join the home' })).toBeVisible();
  await page.getByRole('button', { name: 'Join the home' }).click();
  await expect(page.getByRole('button', { name: 'Create your character' })).toBeVisible();
  await page.getByRole('button', { name: 'Create your character' }).click();
  await expect(page.getByTestId('scene')).toBeVisible();
  await expect(page.locator('.scene-canvas canvas')).toBeVisible();
}

test('two people pair, talk, move, share a mood, and come back', async ({ browser, baseURL }) => {
  const origin = baseURL as string;
  const stamp = Date.now();
  const emailA = `layla.${stamp}@example.test`;
  const emailB = `sami.${stamp}@example.test`;
  const emailC = `third.${stamp}@example.test`;
  const message = `The kettle is on. ${stamp}`;

  const pageErrors: string[] = [];
  const contextA = await newContext(browser, origin);
  const pageA = await contextA.newPage();
  pageA.on('pageerror', (error) => pageErrors.push(error.message));

  await register(pageA, 'Layla', emailA);
  await createHome(pageA, 'The Quiet Flat');

  // A creates the single invitation.
  await pageA.getByRole('button', { name: /Invite your person/ }).click();
  await pageA.getByRole('button', { name: 'Invitation link' }).click();
  const inviteInput = pageA.locator('.invite-link input');
  await expect(inviteInput).toHaveValue(/\/join\//);
  const inviteUrl = await inviteInput.inputValue();
  const token = /\/join\/([A-Za-z0-9_-]+)/.exec(inviteUrl)?.[1];
  expect(token).toBeTruthy();
  await pageA.getByRole('button', { name: 'Close' }).click();

  // B accepts the invitation and creates their character.
  const contextB = await newContext(browser, origin);
  const pageB = await contextB.newPage();
  pageB.on('pageerror', (error) => pageErrors.push(error.message));
  await pageB.goto(`/join/${token}`);
  await expect(pageB.getByText('You have been invited')).toBeVisible();
  await pageB.getByRole('button', { name: 'New here?' }).click();
  await pageB.getByLabel('Your name').fill('Sami');
  await pageB.getByLabel('Email').fill(emailB);
  await pageB.getByLabel('Password').fill(PASSWORD);
  await pageB.getByRole('button', { name: 'Create an account' }).click();
  await joinHome(pageB);

  // A sees the second person arrive through the realtime channel.
  await expect(pageA.locator('.partner-card')).toContainText('Sami');

  // Text message: committed once, delivered live, no duplicate.
  await conversationTab(pageA).click();
  await pageA.getByPlaceholder('Write to your person…').fill(message);
  await pageA.getByPlaceholder('Write to your person…').press('Enter');
  await expect(pageA.locator('.chat-list')).toContainText(message);
  await pageA.getByRole('button', { name: 'Close' }).click();

  await conversationTab(pageB).click();
  await expect(pageB.locator('.chat-list')).toContainText(message);
  await expect(pageB.locator('.chat-list .msg-text').filter({ hasText: message })).toHaveCount(1);
  await pageB.getByRole('button', { name: 'Close' }).click();

  // Room movement is shared as durable state.
  await pageA.getByRole('button', { name: 'Kitchen', exact: true }).click();
  await expect(pageB.locator('.partner-card')).toContainText('Kitchen');

  // Mood is shared and visible to the other person.
  await pageA.locator('.self-actions .chip-btn').first().click();
  await pageA.getByRole('radio', { name: 'Calm' }).click();
  await pageA.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(pageB.locator('.partner-card')).toContainText('Calm');

  // Reload: session, home, character and history survive.
  await pageB.reload();
  await expect(pageB.getByTestId('scene')).toBeVisible();
  await expect(pageB.locator('.scene-canvas canvas')).toBeVisible();
  await conversationTab(pageB).click();
  await expect(pageB.locator('.chat-list')).toContainText(message);
  await pageB.getByRole('button', { name: 'Close' }).click();
  await pageB.waitForTimeout(1200);
  await pageB.screenshot({ path: 'artifacts/home-mobile.png' });

  // A third account cannot use the spent invitation or read the home.
  await contextA.close();
  await contextB.close();
  const contextC = await newContext(browser, origin);
  const pageC = await contextC.newPage();
  pageC.on('pageerror', (error) => pageErrors.push(error.message));
  await register(pageC, 'Third', emailC);

  // The third account is signed in but belongs to no home, so the API refuses it.
  const denied = await pageC.evaluate(async () => (await fetch('/api/messages')).status);
  expect(denied).toBe(403);

  // The spent invitation cannot open a seat or show a join action.
  await pageC.goto(`/join/${token}`);
  await expect(pageC.getByText('That invitation has already been used.')).toBeVisible();
  await expect(pageC.getByRole('button', { name: 'Join the home' })).toHaveCount(0);

  expect(pageErrors).toEqual([]);

  await contextC.close();
});
