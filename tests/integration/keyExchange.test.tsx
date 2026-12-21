import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import KeyExchangePage from '@/app/key_exchange/page';

async function generateAndReadKeyPair(user: ReturnType<typeof userEvent.setup>) {
  const privateField = screen.getByTestId('ecdh-private-key') as HTMLTextAreaElement;
  const publicField = screen.getByTestId('ecdh-public-key') as HTMLTextAreaElement;
  const previousPrivate = privateField.value;
  await user.click(screen.getByTestId('ecdh-generate-keypair'));
  await waitFor(() => expect(privateField.value).not.toBe(previousPrivate));
  await waitFor(() => expect(privateField.value.length).toBeGreaterThan(20));
  return { privateKey: privateField.value, publicKey: publicField.value };
}

describe('ECDH 密钥协商页面', () => {
  it('双方分别使用自己的私钥和对方公钥可以得到相同共享密钥', async () => {
    const user = userEvent.setup();
    render(<KeyExchangePage />);

    expect(screen.getByTestId('security-tag')).toHaveTextContent('安全');
    expect(screen.getByTestId('ecdh-shared-secret')).toHaveValue('');

    const alice = await generateAndReadKeyPair(user);
    const bob = await generateAndReadKeyPair(user);

    await user.clear(screen.getByTestId('ecdh-private-key'));
    await user.type(screen.getByTestId('ecdh-private-key'), alice.privateKey);
    await user.clear(screen.getByTestId('ecdh-public-key'));
    await user.type(screen.getByTestId('ecdh-public-key'), bob.publicKey);
    await user.click(screen.getByTestId('ecdh-compute'));
    await waitFor(() =>
      expect((screen.getByTestId('ecdh-shared-secret') as HTMLTextAreaElement).value.length).toBeGreaterThan(20),
    );
    const aliceSecret = (screen.getByTestId('ecdh-shared-secret') as HTMLTextAreaElement).value;

    await user.clear(screen.getByTestId('ecdh-private-key'));
    await user.type(screen.getByTestId('ecdh-private-key'), bob.privateKey);
    await user.clear(screen.getByTestId('ecdh-public-key'));
    await user.type(screen.getByTestId('ecdh-public-key'), alice.publicKey);
    await user.click(screen.getByTestId('ecdh-compute'));
    await waitFor(() =>
      expect(screen.getByTestId('ecdh-shared-secret')).toHaveValue(aliceSecret),
    );
  });
});
