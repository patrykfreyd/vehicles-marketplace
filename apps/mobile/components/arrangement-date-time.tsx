import { Input } from '@vehicles-marketplace/ui-mobile';

export type ArrangementDateTimeProps = {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
};

export function ArrangementDateTime({ value, onChange, disabled }: ArrangementDateTimeProps) {
  const [date = '', time = ''] = value.split('T');
  return (
    <>
      <Input
        accessibilityLabel="Viewing date (YYYY-MM-DD)"
        placeholder="YYYY-MM-DD"
        value={date}
        editable={!disabled}
        onChangeText={(next) => onChange(`${next}T${time}`)}
      />
      <Input
        accessibilityLabel="Viewing time (HH:MM, local time)"
        placeholder="HH:MM"
        value={time}
        editable={!disabled}
        onChangeText={(next) => onChange(`${date}T${next}`)}
      />
    </>
  );
}
