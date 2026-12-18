import { useEffect, useState } from 'react';
import {
  ApiErrorSchema,
  PhoneVerificationConfirmSchema,
  PhoneVerificationRequestSchema,
  PhoneVerificationStatusSchema,
} from '@vehicles-marketplace/validation';
import type { createApiClient } from './index';

export function usePhoneVerification(client: ReturnType<typeof createApiClient>) {
  const [status, setStatus] = useState<ReturnType<typeof PhoneVerificationStatusSchema.parse>>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [codeSent, setCodeSent] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void client
      .GET('/api/v1/users/me/phone', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setStatus(PhoneVerificationStatusSchema.parse(data));
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage('Unable to load phone verification.');
      });
    return () => controller.abort();
  }, [client]);

  async function send(phoneNumber: string) {
    const input = PhoneVerificationRequestSchema.safeParse({ phoneNumber });
    if (!input.success) {
      setMessage(input.error.issues[0]?.message ?? 'Enter a valid mobile number.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const { response, error } = await client.POST('/api/v1/users/me/phone/verify-request', {
        body: input.data,
      });
      if (!response.ok) {
        setMessage(errorMessage(response, error, 'Unable to send a verification text.'));
        return;
      }
      setCodeSent(true);
      setMessage('Verification code sent.');
    } catch {
      setMessage('Unable to send a verification text.');
    } finally {
      setBusy(false);
    }
  }

  async function confirm(code: string) {
    const input = PhoneVerificationConfirmSchema.safeParse({ code });
    if (!input.success) {
      setMessage(input.error.issues[0]?.message ?? 'Enter the verification code.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const { response, data, error } = await client.POST('/api/v1/users/me/phone/verify-confirm', {
        body: input.data,
      });
      if (!response.ok) {
        setMessage(errorMessage(response, error, 'Unable to verify the code.'));
        return;
      }
      setStatus(PhoneVerificationStatusSchema.parse(data));
      setCodeSent(false);
      setMessage('Mobile number verified.');
    } catch {
      setMessage('Unable to verify the code.');
    } finally {
      setBusy(false);
    }
  }

  return { status, message, busy, codeSent, send, confirm };
}

function errorMessage(response: Response, error: unknown, fallback: string) {
  const parsed = ApiErrorSchema.safeParse(error);
  return response.status < 500 && parsed.success ? parsed.data.message : fallback;
}
