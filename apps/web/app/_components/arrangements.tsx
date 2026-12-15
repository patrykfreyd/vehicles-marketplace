'use client';

import { useId } from 'react';
import {
  describeOffer,
  describeViewing,
  useArrangementActions,
  useArrangementDeadline,
  type ArrangementAction,
  type ArrangementCard,
  type ArrangementCommand,
} from '@vehicles-marketplace/api-client/messaging';
import { Button, Card, ConfirmDialog, Input } from '@vehicles-marketplace/ui-web';
import type { ConversationRole, Offer, ViewingRequest } from '@vehicles-marketplace/validation';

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
  const form = useArrangementActions(
    submit,
    initialInput ? actions.find((action) => action.input === initialInput) : undefined,
  );
  const id = useId();
  const selected =
    form.selected && actions.some((action) => action.label === form.selected?.label)
      ? form.selected
      : undefined;
  const price = selected?.input === 'price';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button
            key={action.label}
            type="button"
            variant="secondary"
            disabled={form.busy}
            onClick={() => form.choose(action)}
          >
            {action.label}
          </Button>
        ))}
      </div>
      {selected?.input && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            form.submit();
          }}
        >
          <label className="block text-sm font-medium" htmlFor={id}>
            {price ? 'Amount (£)' : 'Viewing date and time (local time)'}
          </label>
          <Input
            id={id}
            type={price ? 'text' : 'datetime-local'}
            inputMode={price ? 'decimal' : undefined}
            required
            value={form.value}
            disabled={form.busy}
            onChange={(event) => form.setValue(event.currentTarget.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={form.busy}>
              {price
                ? selected.label === 'Counter'
                  ? 'Send counteroffer'
                  : 'Send offer'
                : 'Send viewing time'}
            </Button>
            <Button type="button" variant="secondary" onClick={form.close} disabled={form.busy}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {form.error && (
        <p className="text-sm text-error" role="alert">
          {form.error}
        </p>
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
    </div>
  );
}

function CardContents({ card, submit }: { card: ArrangementCard; submit?: Submit }) {
  return (
    <Card className="space-y-2 p-4">
      <h3 className="font-semibold">{card.title}</h3>
      {card.lines.map((line) => (
        <p className="text-sm" key={line}>
          {line}
        </p>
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
