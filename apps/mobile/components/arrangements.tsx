import { Text, View } from 'react-native';
import {
  describeOffer,
  describeViewing,
  useArrangementActions,
  useArrangementDeadline,
  type ArrangementAction,
  type ArrangementCard,
  type ArrangementCommand,
} from '@vehicles-marketplace/api-client/messaging';
import {
  Button,
  Card,
  CardTitle,
  ConfirmDialog,
  Input,
  Modal,
  ModalTitle,
  rnStyle,
  useTheme,
} from '@vehicles-marketplace/ui-mobile';
import type { ConversationRole, Offer, ViewingRequest } from '@vehicles-marketplace/validation';
import { ArrangementDateTime } from './arrangement-date-time';

type Submit = (command: ArrangementCommand) => Promise<unknown>;

export function ArrangementControls({
  actions,
  submit,
  initialInput,
}: {
  actions: ArrangementAction[];
  submit: Submit;
  initialInput?: ArrangementAction['input'];
}) {
  const { tokens } = useTheme();
  const form = useArrangementActions(
    submit,
    initialInput ? actions.find((action) => action.input === initialInput) : undefined,
  );
  const selected =
    form.selected && actions.some((action) => action.label === form.selected?.label)
      ? form.selected
      : undefined;
  const price = selected?.input === 'price';
  return (
    <View style={rnStyle({ gap: 8 })}>
      <View style={rnStyle({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 })}>
        {actions.map((action) => (
          <Button
            key={action.label}
            variant="secondary"
            disabled={form.busy}
            onPress={() => form.choose(action)}
          >
            {action.label}
          </Button>
        ))}
      </View>
      {selected?.input && (
        <Modal
          open
          onOpenChange={(open) => {
            if (!open) form.close();
          }}
        >
          <ModalTitle>{selected.label}</ModalTitle>
          <View style={rnStyle({ gap: 8, marginTop: 12 })}>
            <Text style={rnStyle({ color: tokens.text })}>
              {price ? 'Amount (£)' : 'Viewing date and time (local time)'}
            </Text>
            {price ? (
              <Input
                accessibilityLabel="Amount in pounds"
                keyboardType="decimal-pad"
                editable={!form.busy}
                value={form.value}
                onChangeText={form.setValue}
              />
            ) : (
              <ArrangementDateTime
                value={form.value}
                onChange={form.setValue}
                disabled={form.busy}
              />
            )}
            <View style={rnStyle({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 })}>
              <Button loading={form.busy} onPress={form.submit}>
                {price
                  ? selected.label === 'Counter'
                    ? 'Send counteroffer'
                    : 'Send offer'
                  : 'Send viewing time'}
              </Button>
              <Button variant="secondary" disabled={form.busy} onPress={form.close}>
                Cancel
              </Button>
            </View>
            {form.error && (
              <Text accessibilityRole="alert" style={rnStyle({ color: tokens.error })}>
                {form.error}
              </Text>
            )}
          </View>
        </Modal>
      )}
      {form.error && !selected?.input && (
        <Text accessibilityRole="alert" style={rnStyle({ color: tokens.error })}>
          {form.error}
        </Text>
      )}
      {selected?.confirmation && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) form.close();
          }}
          title={selected.confirmation}
          confirmLabel={selected.label}
          destructive={selected.destructive ?? false}
          loading={form.busy}
          onConfirm={form.submit}
        />
      )}
    </View>
  );
}

function CardContents({ card, submit }: { card: ArrangementCard; submit?: Submit }) {
  const { tokens } = useTheme();
  return (
    <Card style={rnStyle({ gap: 8 })}>
      <CardTitle>{card.title}</CardTitle>
      {card.lines.map((line) => (
        <Text key={line} style={rnStyle({ color: tokens.text })}>
          {line}
        </Text>
      ))}
      {submit && card.actions.length > 0 && (
        <ArrangementControls actions={card.actions} submit={submit} />
      )}
    </Card>
  );
}

export function OfferCard({
  offer,
  role,
  submit,
}: {
  offer: Offer;
  role: ConversationRole;
  submit?: Submit;
}) {
  return <CardContents card={describeOffer(offer, role)} submit={submit} />;
}

export function ViewingCard({
  viewing,
  role,
  submit,
}: {
  viewing: ViewingRequest;
  role: ConversationRole;
  submit?: Submit;
}) {
  const now = useArrangementDeadline(viewing);
  return <CardContents card={describeViewing(viewing, role, now)} submit={submit} />;
}
