import { useState } from 'react';
import { View } from 'react-native';
import { Button, FormField, Select, rnStyle } from '@vehicles-marketplace/ui-mobile';
import {
  ModificationCategorySchema,
  ServiceHistoryTypeSchema,
  type DraftState,
} from '@vehicles-marketplace/validation';
import {
  saveDraftVehicle,
  useAdvertFields,
  useDetailsFields,
  useDraftAccessories,
  useDraftDetail,
  useManualVehicle,
  usePriceFields,
  useWizardAction,
  type AdvertFields,
  type DetailsFields,
  type PriceFields,
} from '@vehicles-marketplace/advert-wizard';
import { money } from '@vehicles-marketplace/utils';
import { apiClient } from '../../lib/api-client';
import {
  Actions,
  Alert,
  Copy,
  FormProvider,
  Panel,
  TextField,
  storage,
  type StepProps,
} from './shared';

export function VehicleForm({ draft, proceed, exit }: StepProps) {
  const [editing, setEditing] = useState(false);
  const action = useWizardAction();
  if (draft.step === 'vehicle' || !draft.vehicleName || editing)
    return <ManualVehicle draft={draft} proceed={proceed} exit={exit} />;
  return (
    <>
      <Panel>
        <Copy kind="heading">{draft.vehicleName}</Copy>
        <Copy>{draft.listing.vehicle.registration}</Copy>
      </Panel>
      <Alert>{action.error}</Alert>
      <Actions busy={action.busy} valid next={() => void action.run(proceed)} />
      <Button variant="secondary" disabled={action.busy} onPress={() => setEditing(true)}>
        Change derivative
      </Button>
    </>
  );
}

function ManualVehicle({ draft, proceed, exit }: StepProps) {
  const { listing } = draft;
  const { form, ready, fields, choose, forget } = useManualVehicle(apiClient, storage, listing);
  const action = useWizardAction();
  const submit = form.handleSubmit((values) =>
    action.run(async () => {
      await saveDraftVehicle(apiClient, listing.id, values);
      await forget();
      await proceed();
    }),
  );
  return (
    <FormProvider {...form}>
      <TextField
        name="registration"
        label="Registration"
        editable={ready && !action.busy && !listing.vehicle.vehicleLookupId}
        uppercase
      />
      {fields.map((option, index) => (
        <View key={option.name} style={rnStyle({ gap: 6 })}>
          <FormField
            name={option.name}
            label={option.label}
            render={(field) =>
              option.enabled && option.data && ready && !action.busy ? (
                <Select
                  value={field.value}
                  onValueChange={(value) => choose(index, value)}
                  options={option.data.map(({ id, name }) => ({ value: id, label: name }))}
                  placeholder={`Choose ${option.label.toLowerCase()}`}
                  label={option.label}
                  invalid={field.invalid}
                />
              ) : (
                <Copy kind="muted">
                  {option.enabled && !option.error && !option.data
                    ? 'Loading…'
                    : 'Choose the vehicle options above first.'}
                </Copy>
              )
            }
          />
          {option.error && (
            <>
              <Alert>{option.error}</Alert>
              <Button variant="secondary" onPress={option.reload}>
                Retry
              </Button>
            </>
          )}
          {option.data?.length === 0 && (
            <Copy kind="muted">There are no matching catalogue options.</Copy>
          )}
        </View>
      ))}
      <Alert>{action.error}</Alert>
      <Actions
        busy={action.busy}
        valid={ready && form.formState.isValid}
        next={() => void submit()}
        save={ready ? () => void action.run(exit) : undefined}
      />
    </FormProvider>
  );
}

export function DetailsForm(props: StepProps) {
  const { listing } = props.draft;
  const { form, ready, action, submit, saveDraft } = useDetailsFields(apiClient, storage, props);
  const editable = ready && !action.busy;
  return (
    <>
      <FormProvider {...form}>
        <TextField<DetailsFields>
          name="mileage"
          label="Mileage (miles)"
          numeric="numeric"
          editable={editable}
        />
        <TextField<DetailsFields>
          name="owners"
          label="Number of owners"
          numeric="numeric"
          editable={editable}
        />
        <TextField<DetailsFields>
          name="firstRegistered"
          label="Date first registered"
          description="YYYY-MM-DD"
          editable={editable}
        />
        <FormField<DetailsFields>
          name="serviceHistory"
          label="Service history"
          render={(field) =>
            editable ? (
              <Select
                value={field.value}
                onValueChange={field.onChange}
                label="Service history"
                options={[
                  { value: '', label: 'Not supplied' },
                  ...ServiceHistoryTypeSchema.options.map((item) => ({
                    value: item,
                    label: item.toLowerCase(),
                  })),
                ]}
              />
            ) : (
              <Copy kind="muted">{String(field.value || 'Not supplied').toLowerCase()}</Copy>
            )
          }
        />
        <TextField<DetailsFields>
          name="conditionNotes"
          label="Condition"
          multiline
          editable={editable}
        />
        <TextField<DetailsFields>
          name="additionalNotes"
          label="Additional notes for buyers"
          multiline
          editable={editable}
        />
      </FormProvider>
      <Accessories listing={listing} />
      <Alert>{action.error}</Alert>
      <Actions
        busy={action.busy}
        valid={ready && form.formState.isValid}
        next={() => void submit()}
        save={ready ? () => void saveDraft() : undefined}
      />
    </>
  );
}

function Accessories({ listing }: { listing: DraftState['listing'] }) {
  const a = useDraftAccessories(apiClient, storage, listing);
  const [selected, setSelected] = useState('');
  const options =
    a.options.data?.filter(
      (option) => !a.equipment.some((item) => item.equipmentId === option.id),
    ) ?? [];
  const form = a.modification.form;
  const editable = a.modification.ready && !a.action.busy;
  return (
    <>
      <Panel>
        <Copy kind="heading">Equipment</Copy>
        {a.equipment.map((item) => (
          <View key={item.id} style={rnStyle({ gap: 4 })}>
            <Copy>
              {a.options.data?.find((option) => option.id === item.equipmentId)?.name ??
                item.equipmentId}
            </Copy>
            <Button
              variant="secondary"
              disabled={a.action.busy}
              onPress={() => void a.removeEquipment(item.id)}
            >
              Remove equipment
            </Button>
          </View>
        ))}
        {a.options.error ? (
          <>
            <Alert>{a.options.error}</Alert>
            <Button variant="secondary" onPress={a.options.reload}>
              Retry
            </Button>
          </>
        ) : (
          a.options.data &&
          !a.action.busy && (
            <Select
              value={options.some((item) => item.id === selected) ? selected : undefined}
              label="Equipment"
              placeholder="Choose equipment"
              onValueChange={setSelected}
              options={options.map(({ id, name }) => ({ value: id, label: name }))}
            />
          )
        )}
        <Button
          variant="secondary"
          disabled={!options.some((item) => item.id === selected) || a.action.busy}
          onPress={() => void a.addEquipment(selected)}
        >
          Add equipment
        </Button>
      </Panel>
      <Panel>
        <Copy kind="heading">Modifications</Copy>
        {a.modifications.map((item) => (
          <View key={item.id} style={rnStyle({ gap: 4 })}>
            <Copy>
              {[
                item.category.toLowerCase().replaceAll('_', ' '),
                item.brand,
                item.product,
                item.description,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Copy>
            <Button
              variant="secondary"
              disabled={a.action.busy}
              onPress={() => void a.removeModification(item.id)}
            >
              Remove modification
            </Button>
          </View>
        ))}
        <FormProvider {...form}>
          <FormField
            name="category"
            label="Category"
            render={(field) =>
              editable ? (
                <Select
                  value={field.value}
                  label="Modification category"
                  onValueChange={field.onChange}
                  options={ModificationCategorySchema.options.map((item) => ({
                    value: item,
                    label: item.toLowerCase().replaceAll('_', ' '),
                  }))}
                />
              ) : (
                <Copy kind="muted">{String(field.value).toLowerCase().replaceAll('_', ' ')}</Copy>
              )
            }
          />
          <TextField name="brand" label="Brand" editable={editable} />
          <TextField name="product" label="Product" editable={editable} />
          <TextField
            name="description"
            label="Modification description"
            multiline
            editable={editable}
          />
          <Button
            disabled={!editable || !form.formState.isValid}
            variant="secondary"
            onPress={() => void a.addModification()}
          >
            Add modification
          </Button>
        </FormProvider>
      </Panel>
      <Alert>{a.action.error}</Alert>
    </>
  );
}

export function AdvertForm(props: StepProps) {
  const { form, ready, action, submit, saveDraft } = useAdvertFields(apiClient, storage, props);
  const { isValid, errors } = form.formState;
  return (
    <FormProvider {...form}>
      <TextField<AdvertFields> name="title" label="Advert title" editable={ready && !action.busy} />
      <TextField<AdvertFields>
        name="description"
        label="Advert description"
        multiline
        editable={ready && !action.busy}
      />
      {ready && (
        <Copy kind="muted">
          Advert completeness{' '}
          {2 - Number(Boolean(errors.title)) - Number(Boolean(errors.description))} of 2 required
          fields
        </Copy>
      )}
      <Alert>{action.error}</Alert>
      <Actions
        busy={action.busy}
        valid={ready && isValid}
        next={() => void submit()}
        save={ready ? () => void saveDraft() : undefined}
      />
    </FormProvider>
  );
}

export function PriceForm(props: StepProps) {
  const market = useDraftDetail(apiClient, props.draft.listing.id);
  const assessment = market.data?.priceAssessment;
  const { form, ready, action, submit, saveDraft } = usePriceFields(apiClient, storage, props);
  return (
    <FormProvider {...form}>
      <Panel>
        <Copy kind="heading">Provisional market range</Copy>
        {assessment ? (
          <Copy>
            {money(assessment.marketRangeLowPence)}–{money(assessment.marketRangeHighPence)} based
            on {assessment.comparableCount} advertised comparables.
          </Copy>
        ) : (
          <Copy kind="muted">
            {market.error
              ? 'Market data is currently unavailable.'
              : market.data
                ? 'There are too few comparable listings to show a range.'
                : 'Checking comparable listings…'}
          </Copy>
        )}
      </Panel>
      <TextField<PriceFields>
        name="price"
        label="Asking price (£)"
        numeric="decimal-pad"
        editable={ready && !action.busy}
      />
      <Alert>{action.error}</Alert>
      <Actions
        busy={action.busy}
        valid={ready && form.formState.isValid}
        next={() => void submit()}
        save={ready ? () => void saveDraft() : undefined}
      />
    </FormProvider>
  );
}
