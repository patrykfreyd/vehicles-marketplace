'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePhoneVerification } from '@vehicles-marketplace/api-client';
import { Badge, Button, Input } from '@vehicles-marketplace/ui-web';
import { apiClient } from '../_lib/api-client';
import { useSession } from '../_lib/auth-client';

export default function VerifyPhonePage() {
  const { data: session, isPending } = useSession();
  return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-3xl font-semibold">Verify your mobile number</h1>
      {isPending ? (
        <p role="status">Checking your account…</p>
      ) : session ? (
        <PhoneSettings key={session.user.id} />
      ) : (
        <Link href="/login" className="underline">
          Log in to verify your mobile number.
        </Link>
      )}
    </main>
  );
}

function PhoneSettings() {
  const { status, message, busy, codeSent, send, confirm } = usePhoneVerification(apiClient);
  const [number, setNumber] = useState('');
  const [code, setCode] = useState('');
  return (
    <div className="space-y-4">
      <p>Confirm your email and mobile number to earn the Verified Seller badge.</p>
      {status?.verifiedSeller && <Badge variant="success">Verified Seller</Badge>}
      {status?.phoneVerified && <p>Verified number ending in {status.phoneLastFour}</p>}
      {status?.available === false && <p>Text verification is currently unavailable.</p>}
      {status?.available && (
        <>
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              void send(number);
            }}
          >
            <label className="block">
              Mobile number
              <Input
                type="tel"
                autoComplete="tel"
                required
                maxLength={40}
                value={number}
                onChange={(event) => setNumber(event.target.value)}
              />
            </label>
            <Button type="submit" disabled={busy}>
              {codeSent ? 'Send a new code' : 'Text me a code'}
            </Button>
          </form>
          {codeSent && (
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void confirm(code);
              }}
            >
              <label className="block">
                Verification code
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={10}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                />
              </label>
              <Button type="submit" disabled={busy}>
                Verify number
              </Button>
            </form>
          )}
        </>
      )}
      <p role="status">{message || (!status ? 'Loading phone verification…' : '')}</p>
    </div>
  );
}
