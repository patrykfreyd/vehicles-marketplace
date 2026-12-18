'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Button, Card, FormField, Input, showToast } from '@vehicles-marketplace/ui-web';
import { ModerationAppealRequestSchema } from '@vehicles-marketplace/validation';
import { useForm, FormProvider } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { apiClient } from '../_lib/api-client';

type Appeal = z.infer<typeof ModerationAppealRequestSchema>;
export default function SupportPage() {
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
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <Link href="/" className="underline">
        Home
      </Link>
      <h1 className="text-2xl font-semibold">Moderation support</h1>
      <p>
        Ask our team to review a suspended advert or account. Use the email address associated with
        your account.
      </p>
      <Card className="p-5">
        {reference ? (
          <p role="status">
            Your request has been received. Keep your reference {reference}. Our team can contact
            you by email.
          </p>
        ) : (
          <FormProvider {...form}>
            <form className="space-y-4" onSubmit={submit}>
              <FormField<Appeal>
                name="email"
                label="Email address"
                render={(field) => <Input {...field} type="email" autoComplete="email" />}
              />
              <FormField<Appeal>
                name="details"
                label="What would you like us to review?"
                render={(field) => (
                  <textarea
                    {...field}
                    rows={5}
                    maxLength={4000}
                    className="w-full rounded-md border border-border bg-surface p-2"
                  />
                )}
              />
              <Button type="submit" loading={form.formState.isSubmitting}>
                Send request
              </Button>
            </form>
          </FormProvider>
        )}
      </Card>
    </main>
  );
}
