import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text, View } from 'react-native';
import type { ReactNode } from 'react';
import { FormProvider, type FieldValues } from 'react-hook-form';
import { Button, FormField, Input, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import type { DraftStorage } from '@vehicles-marketplace/advert-wizard';
export type { WizardStepProps as StepProps } from '@vehicles-marketplace/advert-wizard';

export const storage: DraftStorage = {
  read: (key) => AsyncStorage.getItem(key),
  write: (key, value) => AsyncStorage.setItem(key, value),
  remove: (key) => AsyncStorage.removeItem(key),
};

export function Copy({
  children,
  kind = 'body',
}: {
  children: ReactNode;
  kind?: 'body' | 'muted' | 'heading' | 'title' | 'error';
}) {
  const { tokens } = useTheme();
  const heading = kind === 'heading' || kind === 'title';
  return (
    <Text
      accessibilityRole={heading ? 'header' : kind === 'error' ? 'alert' : undefined}
      style={rnStyle({
        color: kind === 'error' ? tokens.error : kind === 'muted' ? tokens.textMuted : tokens.text,
        fontSize: kind === 'title' ? 28 : kind === 'heading' ? 18 : 15,
        fontWeight: heading ? '600' : '400',
      })}
    >
      {children}
    </Text>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return children ? <Copy kind="error">{children}</Copy> : null;
}

export function Panel({ children }: { children: ReactNode }) {
  const { tokens } = useTheme();
  return (
    <View
      style={rnStyle({
        borderRadius: 12,
        borderWidth: 1,
        borderColor: tokens.border,
        backgroundColor: tokens.surface,
        padding: 14,
        gap: 12,
      })}
    >
      {children}
    </View>
  );
}

export function TextField<T extends FieldValues>({
  name,
  label,
  multiline,
  numeric,
  editable = true,
  description,
  uppercase,
}: {
  name: keyof T & string;
  label: string;
  multiline?: boolean;
  numeric?: 'numeric' | 'decimal-pad';
  editable?: boolean;
  description?: string;
  uppercase?: boolean;
}) {
  return (
    <FormField<T>
      name={name}
      label={label}
      description={description}
      render={(field) => (
        <Input
          value={String(field.value ?? '')}
          onChangeText={field.onChange}
          onBlur={field.onBlur}
          invalid={field.invalid}
          accessibilityHint={field.accessibilityHint}
          accessibilityLabel={label}
          editable={editable}
          multiline={multiline}
          numberOfLines={multiline ? 4 : undefined}
          keyboardType={numeric}
          autoCapitalize={uppercase ? 'characters' : undefined}
          style={
            multiline
              ? rnStyle({ minHeight: 96, textAlignVertical: 'top', paddingTop: 12 })
              : undefined
          }
        />
      )}
    />
  );
}

export function Actions({
  busy,
  valid,
  next,
  save,
}: {
  busy: boolean;
  valid: boolean;
  next: () => void;
  save?: () => void;
}) {
  return (
    <View style={rnStyle({ gap: 8 })}>
      <Button loading={busy} disabled={!valid || busy} onPress={next}>
        Continue
      </Button>
      {save && (
        <Button variant="secondary" disabled={busy} onPress={save}>
          Save draft
        </Button>
      )}
    </View>
  );
}

export { FormProvider };
