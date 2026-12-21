import { expect, test } from '@playwright/test';
import { selectAlgorithm } from './helpers';

test.describe('ECDH 密钥协商', () => {
  test('生成两组密钥，双方计算得到一致共享密钥', async ({ page }) => {
    await page.goto('/key_exchange');
    await expect(page.getByTestId('security-tag')).toHaveText('安全');

    const privateInput = page.getByTestId('ecdh-private-key');
    const publicInput = page.getByTestId('ecdh-public-key');

    const readFreshKeyPair = async (previous: string) => {
      await page.getByTestId('ecdh-generate-keypair').click();
      await expect(privateInput).not.toHaveValue(previous);
      await expect(privateInput).toHaveValue(/^[A-Za-z0-9+/=]{20,}$/);
      return {
        privateKey: await privateInput.inputValue(),
        publicKey: await publicInput.inputValue(),
      };
    };

    const alice = await readFreshKeyPair('');
    const bob = await readFreshKeyPair(alice.privateKey);

    await privateInput.fill(alice.privateKey);
    await publicInput.fill(bob.publicKey);
    await page.getByTestId('ecdh-compute').click();
    await expect(page.getByTestId('ecdh-shared-secret')).not.toHaveValue('');
    const secret = await page.getByTestId('ecdh-shared-secret').inputValue();

    await privateInput.fill(bob.privateKey);
    await publicInput.fill(alice.publicKey);
    await page.getByTestId('ecdh-compute').click();
    await expect(page.getByTestId('ecdh-shared-secret')).toHaveValue(secret);
  });

  test('切换 P-384 算法后可生成并计算共享密钥', async ({ page }) => {
    await page.goto('/key_exchange');
    await selectAlgorithm(page, 'ecdh-algorithm-select', 'ECDH P-384（安全）');

    await page.getByTestId('ecdh-generate-keypair').click();
    await expect(page.getByTestId('ecdh-private-key')).toHaveValue(/^[A-Za-z0-9+/=]{40,}$/);
    const ownPrivate = await page.getByTestId('ecdh-private-key').inputValue();
    const ownPublic = await page.getByTestId('ecdh-public-key').inputValue();

    await page.getByTestId('ecdh-generate-keypair').click();
    await expect(page.getByTestId('ecdh-private-key')).not.toHaveValue(ownPrivate);
    const peerPublic = await page.getByTestId('ecdh-public-key').inputValue();

    await page.getByTestId('ecdh-private-key').fill(ownPrivate);
    await page.getByTestId('ecdh-public-key').fill(peerPublic);
    await page.getByTestId('ecdh-compute').click();
    await expect(page.getByTestId('ecdh-shared-secret')).toHaveValue(/^[A-Za-z0-9+/=]{40,}$/);

    await page.getByTestId('ecdh-private-key').fill(ownPrivate);
    await page.getByTestId('ecdh-public-key').fill(ownPublic);
    await page.getByTestId('ecdh-compute').click();
    const selfSecret = await page.getByTestId('ecdh-shared-secret').inputValue();
    expect(selfSecret.length).toBeGreaterThan(40);
  });
});
