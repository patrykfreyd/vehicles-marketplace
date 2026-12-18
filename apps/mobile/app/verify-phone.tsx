import { useState } from 'react';
import { Link, Stack } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { usePhoneVerification } from '@vehicles-marketplace/api-client';
import { Button, Input, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import { apiClient } from '../lib/api-client';
import { useSession } from '../lib/auth-client';

export default function VerifyPhoneScreen() {
  const { data: session, isPending } = useSession();
  const { tokens } = useTheme();
  return (
    <ScrollView
      style={rnStyle({ backgroundColor: tokens.background })}
      contentContainerStyle={{ padding: 16 }}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: 'Verify your mobile number' }} />
      {isPending ? (
        <Text style={rnStyle({ color: tokens.text })}>Checking your account…</Text>
      ) : session ? (
        <PhoneSettings key={session.user.id} />
      ) : (
        <Link href="/login" style={rnStyle({ color: tokens.text })}>
          Log in to verify your mobile number.
        </Link>
      )}
    </ScrollView>
  );
}

function PhoneSettings() {
  const { tokens } = useTheme();
  const text = rnStyle({ color: tokens.text });
  const { status, message, busy, codeSent, send, confirm } = usePhoneVerification(apiClient);
  const [number, setNumber] = useState('');
  const [code, setCode] = useState('');
  return (
    <View style={rnStyle({ gap: 12 })}>
      <Text style={text}>
        Confirm your email and mobile number to earn the Verified Seller badge.
      </Text>
      {status?.verifiedSeller && <Text style={text}>✓ Verified Seller</Text>}
      {status?.phoneVerified && (
        <Text style={text}>Verified number ending in {status.phoneLastFour}</Text>
      )}
      {status?.available === false && (
        <Text style={text}>Text verification is currently unavailable.</Text>
      )}
      {status?.available && (
        <>
          <Text style={text}>Mobile number</Text>
          <Input
            accessibilityLabel="Mobile number"
            keyboardType="phone-pad"
            autoComplete="tel"
            maxLength={40}
            value={number}
            onChangeText={setNumber}
          />
          <Button disabled={busy} onPress={() => void send(number)}>
            {codeSent ? 'Send a new code' : 'Text me a code'}
          </Button>
          {codeSent && (
            <>
              <Text style={text}>Verification code</Text>
              <Input
                accessibilityLabel="Verification code"
                keyboardType="number-pad"
                autoComplete="one-time-code"
                maxLength={10}
                value={code}
                onChangeText={setCode}
              />
              <Button disabled={busy} onPress={() => void confirm(code)}>
                Verify number
              </Button>
            </>
          )}
        </>
      )}
      <Text style={text} accessibilityLiveRegion="polite">
        {message || (!status ? 'Loading phone verification…' : '')}
      </Text>
    </View>
  );
}
