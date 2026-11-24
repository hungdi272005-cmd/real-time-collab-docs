import { jest } from '@jest/globals';

let verifiedPayload;
let verificationError;
let constructedClientId;
let verificationOptions;

class MockOAuth2Client {
  constructor(clientId) {
    constructedClientId = clientId;
  }

  async verifyIdToken(options) {
    verificationOptions = options;
    if (verificationError) throw verificationError;
    return { getPayload: () => verifiedPayload };
  }
}

jest.unstable_mockModule('google-auth-library', () => ({
  OAuth2Client: MockOAuth2Client,
}));

const { verifyGoogleIdToken } = await import('../src/services/googleAuth.js');

beforeEach(() => {
  process.env.GOOGLE_CLIENT_ID = 'syncdoc-client-id';
  verifiedPayload = {
    sub: 'google-subject',
    email: 'Person@Example.com',
    email_verified: true,
    name: 'Example Person',
  };
  verificationError = undefined;
  constructedClientId = undefined;
  verificationOptions = undefined;
});

test('verifies the ID token for the configured audience and normalizes identity', async () => {
  await expect(verifyGoogleIdToken('signed-id-token')).resolves.toEqual({
    sub: 'google-subject',
    email: 'person@example.com',
    name: 'Example Person',
  });
  expect(constructedClientId).toBe('syncdoc-client-id');
  expect(verificationOptions).toEqual({
    idToken: 'signed-id-token',
    audience: 'syncdoc-client-id',
  });
});

test('rejects invalid, unverified or incomplete identities', async () => {
  verificationError = new Error('invalid signature');
  await expect(verifyGoogleIdToken('bad-token')).rejects.toMatchObject({
    statusCode: 401,
  });

  verificationError = undefined;
  verifiedPayload.email_verified = false;
  await expect(verifyGoogleIdToken('unverified-email')).rejects.toMatchObject({
    statusCode: 401,
  });

  verifiedPayload.email_verified = true;
  verifiedPayload.sub = undefined;
  await expect(verifyGoogleIdToken('missing-sub')).rejects.toMatchObject({
    statusCode: 401,
  });
});

test('reports missing server configuration without attempting token verification', async () => {
  delete process.env.GOOGLE_CLIENT_ID;
  await expect(verifyGoogleIdToken('token')).rejects.toMatchObject({
    statusCode: 503,
  });
  expect(constructedClientId).toBeUndefined();
});
