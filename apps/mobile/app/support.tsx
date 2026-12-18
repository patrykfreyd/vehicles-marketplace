import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import {
  Button,
  Card,
  FormField,
  Input,
  rnStyle,
  showToast,
  useTheme,
} from '@vehicles-marketplace/ui-mobile';
import { ModerationAppealRequestSchema } from '@vehicles-marketplace/validation';
import { useForm, FormProvider } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { apiClient } from '../lib/api-client';

type Appeal = z.infer<typeof ModerationAppealRequestSchema>;
export default function SupportPage() {
  const { tokens } = useTheme();
  const form = useForm<Appeal>({
    resolver: zodResolver(ModerationAppealRequestSchema),
    defaultValues: { email: '', details: '' },
  });
  const [reference, setReference] = useState<string>();
  const submit = form.handleSubmit(async (body) => {
    try {
      const { data } = await apiClient.POST('/api/v1/moderation/appeals', { body });
      if (!data) throw new Error();
      setReference(data.id);
      showToast('success', 'Support request received.');
    } catch {
      showToast('error', 'Unable to submit your request. Please try again later.');
    }
  });
  return (
    <ScrollView
      contentContainerStyle={rnStyle({ padding: 16, gap: 12, backgroundColor: tokens.background })}
    >
      <Text accessibilityRole="header" style={rnStyle({ fontSize: 24, color: tokens.text })}>
        Moderation support
      </Text>
      <Text style={rnStyle({ color: tokens.text })}>
        Ask our team to review a suspended advert or account. Use the email address associated with
        your account.
      </Text>
      <Card>
        {reference ? (
          <Text accessibilityLiveRegion="polite" style={rnStyle({ color: tokens.text })}>
            Your request has been received. Keep your reference {reference}. Our team can contact
            you by email.
          </Text>
        ) : (
          <FormProvider {...form}>
            <View style={rnStyle({ gap: 12 })}>
              <FormField<Appeal>
                name="email"
                label="Email address"
                render={(field) => (
                  <Input
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    invalid={field.invalid}
                    accessibilityHint={field.accessibilityHint}
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />
                )}
              />
              <FormField<Appeal>
                name="details"
                label="What would you like us to review?"
                render={(field) => (
                  <Input
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    invalid={field.invalid}
                    accessibilityHint={field.accessibilityHint}
                    multiline
                    maxLength={4000}
                    style={rnStyle({ height: 130 })}
                  />
                )}
              />
              <Button onPress={() => void submit()} loading={form.formState.isSubmitting}>
                Send request
              </Button>
            </View>
          </FormProvider>
        )}
      </Card>
    </ScrollView>
  );
}
