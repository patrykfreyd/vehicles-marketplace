import { useState } from 'react';
import { View } from 'react-native';
import {
  Button,
  ConfirmDialog,
  FormField,
  Select,
  rnStyle,
  showToast,
} from '@vehicles-marketplace/ui-mobile';
import {
  ModificationCategorySchema,
  ServiceHistoryTypeSchema,
  TYRE_CONDITION_LABELS,
  TyreConditionSchema,
  type DraftState,
} from '@vehicles-marketplace/validation';
import {
  advertChecklistLabels,
  saveDraftVehicle,
  useAdvertFields,
  useDetailsFields,
  useDraftAccessories,
  useDraftCompleteness,
  useManualVehicle,
  usePriceFields,
  useWizardAction,
  type AdvertFields,
  type DetailsFields,
  type PriceFields,
} from '@vehicles-marketplace/advert-wizard';
import {
  money,
  priceAssessmentBasis,
  priceAssessmentLabels,
  priceAssessmentRange,
} from '@vehicles-marketplace/utils';
import { apiClient } from '../../lib/api-client';
import { track } from '../../lib/analytics';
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
      track('VEHICLE_CONFIRMED', {
        listingId: listing.id,
        vehicleId: listing.vehicleId,
        derivativeId: values.derivativeId,
        makeId: values.makeId,
        modelId: values.modelId,
        generationId: values.generationId,
        properties: { matchedManually: true },
      });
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
          name="keysCount"
          label="Number of keys"
          numeric="numeric"
          editable={editable}
        />
        <FormField<DetailsFields>
          name="tyreCondition"
          label="Tyre condition"
          render={(field) =>
            editable ? (
              <Select
                label="Tyre condition"
                value={field.value}
                onValueChange={field.onChange}
                options={[
                  { value: '', label: 'Not supplied' },
                  ...TyreConditionSchema.options.map((value) => ({
                    value,
                    label: TYRE_CONDITION_LABELS[value],
                  })),
                ]}
              />
            ) : (
              <Copy kind="muted">
                {field.value
                  ? TYRE_CONDITION_LABELS[field.value as keyof typeof TYRE_CONDITION_LABELS]
                  : 'Not supplied'}
              </Copy>
            )
          }
        />
        <TextField<DetailsFields>
          name="recentMaintenanceNotes"
          label="Recent maintenance"
          multiline
          editable={editable}
        />
        <TextField<DetailsFields>
          name="conditionNotes"
          label="Cosmetic condition"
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
  const {
    form,
    ready,
    action,
    submit,
    saveDraft,
    regenerate,
    requestGeneration,
    generate,
    confirmOpen,
    setConfirmOpen,
  } = useAdvertFields(apiClient, storage, props, (message) => showToast('error', message));
  const { isValid } = form.formState;
  return (
    <FormProvider {...form}>
      <Button variant="secondary" disabled={!ready || action.busy} onPress={requestGeneration}>
        {regenerate ? 'Regenerate advert' : 'Generate advert'}
      </Button>
      <TextField<AdvertFields> name="title" label="Advert title" editable={ready && !action.busy} />
      <TextField<AdvertFields>
        name="description"
        label="Advert description"
        multiline
        editable={ready && !action.busy}
      />
      <Completeness listingId={props.draft.listing.id} saved />
      <Alert>{action.error}</Alert>
      <Actions
        busy={action.busy}
        valid={ready && isValid}
        next={() => void submit()}
        save={ready ? () => void saveDraft() : undefined}
      />
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Replace your advert text?"
        description="This will replace your current title and description."
        confirmLabel={regenerate ? 'Regenerate' : 'Generate'}
        onConfirm={() => void generate()}
      />
    </FormProvider>
  );
}

export function Completeness({ listingId, saved = false }: { listingId: string; saved?: boolean }) {
  const { data, error, reload } = useDraftCompleteness(apiClient, listingId);
  return (
    <Panel>
      {data ? (
        <>
          <Copy kind="heading">
            {saved ? 'Saved advert completeness' : 'Advert completeness'} · {data.score}/100
          </Copy>
          {!saved &&
            data.items.map(({ field, status, message }) => (
              <Copy key={field}>
                {status === 'OK' ? `${advertChecklistLabels[field] ?? field} complete` : message}
              </Copy>
            ))}
        </>
      ) : !error ? (
        <Copy>Checking advert completeness…</Copy>
      ) : null}
      {error && (
        <>
          <Alert>{error}</Alert>
          <Button variant="secondary" onPress={reload}>
            Retry completeness check
          </Button>
        </>
      )}
    </Panel>
  );
}

export function PriceForm(props: StepProps) {
  const { form, ready, action, submit, saveDraft, market, hasCandidatePrice } = usePriceFields(
    apiClient,
    storage,
    props,
  );
  const assessment = market.data?.assessment;
  const recommended = market.data?.recommendedPricePence;
  const range = priceAssessmentRange(assessment);
  return (
    <FormProvider {...form}>
      <Panel>
        <Copy kind="heading">Estimated market range</Copy>
        {assessment && range ? (
          <>
            {hasCandidatePrice && <Copy>{priceAssessmentLabels[assessment.assessment]}</Copy>}
            <Copy>
              {range} based on {priceAssessmentBasis(assessment)}.
            </Copy>
            {recommended != null && (
              <Copy>Recommended asking price {money(recommended, 'exact')}</Copy>
            )}
          </>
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
