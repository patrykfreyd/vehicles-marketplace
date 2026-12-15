import { useState } from 'react';
import { Platform } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { localDateTime } from '@vehicles-marketplace/api-client/messaging';
import { Button } from '@vehicles-marketplace/ui-mobile';
import type { ArrangementDateTimeProps } from './arrangement-date-time';

export function ArrangementDateTime({ value, onChange, disabled }: ArrangementDateTimeProps) {
  const [mode, setMode] = useState<'date' | 'time'>();
  const [today] = useState(() => new Date());
  const selected = value ? new Date(value) : undefined;
  const initial = selected ?? new Date(today.getTime() + 60 * 60_000);
  return (
    <>
      <Button variant="secondary" disabled={disabled} onPress={() => setMode('date')}>
        {selected?.toLocaleDateString('en-GB', { dateStyle: 'medium' }) ?? 'Choose viewing date'}
      </Button>
      <Button variant="secondary" disabled={disabled} onPress={() => setMode('time')}>
        {selected?.toLocaleTimeString('en-GB', { timeStyle: 'short' }) ?? 'Choose viewing time'}
      </Button>
      {mode && (
        <>
          <DateTimePicker
            value={initial}
            mode={mode}
            minimumDate={mode === 'date' ? today : undefined}
            onValueChange={(_, next) => {
              const updated = new Date(initial);
              if (mode === 'date')
                updated.setFullYear(next.getFullYear(), next.getMonth(), next.getDate());
              else updated.setHours(next.getHours(), next.getMinutes(), 0, 0);
              onChange(localDateTime(updated));
              if (Platform.OS === 'android') setMode(undefined);
            }}
            onDismiss={() => setMode(undefined)}
          />
          {Platform.OS === 'ios' && (
            <Button
              variant="secondary"
              onPress={() => {
                if (!selected) onChange(localDateTime(initial));
                setMode(undefined);
              }}
            >
              Done
            </Button>
          )}
        </>
      )}
    </>
  );
}
