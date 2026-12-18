import { useState } from 'react';
import { Text, View } from 'react-native';
import {
  Button,
  ConfirmDialog,
  Input,
  Modal,
  ModalTitle,
  Select,
  rnStyle,
  showToast,
  useTheme,
} from '@vehicles-marketplace/ui-mobile';
import {
  ApiErrorSchema,
  REPORT_REASON_LABELS,
  ReportRequestSchema,
  type ReportRequest,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../lib/api-client';

export function ReportButton({
  entityType,
  entityId,
  label,
}: Pick<ReportRequest, 'entityType' | 'entityId'> & { label: string }) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const parsed = ReportRequestSchema.safeParse({ entityType, entityId, reason, details });
    if (!parsed.success) {
      setInvalid(true);
      return;
    }
    setBusy(true);
    try {
      const result = await apiClient.POST('/api/v1/reports', { body: parsed.data });
      if (!result.data)
        throw new Error(
          ApiErrorSchema.safeParse(result.error).data?.message || 'Unable to submit your report.',
        );
      showToast('success', 'Report submitted for review.');
      setOpen(false);
      setReason('');
      setDetails('');
      setInvalid(false);
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Unable to submit your report.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="ghost" onPress={() => setOpen(true)}>
        {label}
      </Button>
      <Modal
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <ModalTitle>{label}</ModalTitle>
        <View style={rnStyle({ gap: 12, marginTop: 12 })}>
          <Select
            label="Report reason"
            placeholder="Select a reason"
            value={reason}
            options={Object.entries(REPORT_REASON_LABELS).map(([value, label]) => ({
              value,
              label,
            }))}
            onValueChange={(value) => {
              setReason(value);
              setInvalid(false);
            }}
            invalid={invalid}
          />
          {invalid && (
            <Text accessibilityRole="alert" style={rnStyle({ color: tokens.error })}>
              Select a report reason.
            </Text>
          )}
          <Input
            accessibilityLabel="Additional details"
            placeholder="Additional details (optional)"
            multiline
            maxLength={4000}
            value={details}
            onChangeText={setDetails}
            style={rnStyle({ height: 100 })}
          />
          <Button onPress={() => void submit()} loading={busy}>
            Submit report
          </Button>
          <Button variant="secondary" disabled={busy} onPress={() => setOpen(false)}>
            Cancel
          </Button>
        </View>
      </Modal>
    </>
  );
}

export function BlockUserButton({ userId, onBlocked }: { userId: string; onBlocked?: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  async function block() {
    setBusy(true);
    try {
      const result = await apiClient.POST('/api/v1/users/{id}/block', {
        params: { path: { id: userId } },
      });
      if (!result.data)
        throw new Error(
          ApiErrorSchema.safeParse(result.error).data?.message || 'Unable to block user.',
        );
      setBlocked(true);
      setOpen(false);
      showToast('success', 'User blocked.');
      onBlocked?.();
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Unable to block user.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="ghost" disabled={blocked} onPress={() => setOpen(true)}>
        {blocked ? 'User blocked' : 'Block user'}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Block this user?"
        description="Neither of you will be able to send messages, and their cars will be hidden from your search and feed."
        confirmLabel="Block user"
        loading={busy}
        onConfirm={() => void block()}
      />
    </>
  );
}
