'use client';

import { useState } from 'react';
import { FormProvider, type FieldValues } from 'react-hook-form';
import { Button, ConfirmDialog, FormField, Input, showToast } from '@vehicles-marketplace/ui-web';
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
import { apiClient } from '../../_lib/api-client';
import { track } from '../../_lib/analytics';
import { storage, Alert, type StepProps } from './shared';

const controlClass = 'rounded-md border border-border bg-background p-2 text-text';

function TextField<T extends FieldValues>({
  name,
  label,
  multiline,
  numeric,
  date,
}: {
  name: keyof T & string;
  label: string;
  multiline?: boolean;
  numeric?: 'numeric' | 'decimal';
  date?: boolean;
}) {
  return (
    <FormField<T>
      name={name}
      label={label}
      render={({ invalid, ...field }) =>
        multiline ? (
          <textarea {...field} rows={4} className={controlClass} />
        ) : (
          <Input {...field} invalid={invalid} inputMode={numeric} type={date ? 'date' : 'text'} />
        )
      }
    />
  );
}

function Actions({ busy, valid, save }: { busy: boolean; valid: boolean; save: () => void }) {
  return (
    <div className="flex flex-wrap gap-3">
      <Button type="submit" disabled={!valid || busy} loading={busy}>
        Continue
      </Button>
      <Button type="button" variant="secondary" disabled={busy} onClick={save}>
        Save draft
      </Button>
    </div>
  );
}

export function VehicleForm({ draft, proceed, exit }: StepProps) {
  const [editing, setEditing] = useState(false);
  const action = useWizardAction();
  return draft.step !== 'vehicle' && draft.vehicleName && !editing ? (
    <div className="space-y-4">
      <p className="font-semibold">{draft.vehicleName}</p>
      <p>{draft.listing.vehicle.registration}</p>
      <Alert>{action.error}</Alert>
      <div className="flex flex-wrap gap-3">
        <Button loading={action.busy} onClick={() => void action.run(proceed)}>
          Continue
        </Button>
        <Button variant="secondary" disabled={action.busy} onClick={() => setEditing(true)}>
          Change derivative
        </Button>
      </div>
    </div>
  ) : (
    <ManualVehicle draft={draft} proceed={proceed} exit={exit} />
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
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={!ready || action.busy} className="grid gap-4 sm:grid-cols-2">
          <FormField
            name="registration"
            label="Registration"
            render={({ invalid, ...field }) => (
              <Input
                {...field}
                invalid={invalid}
                readOnly={Boolean(listing.vehicle.vehicleLookupId)}
                autoCapitalize="characters"
              />
            )}
          />
          {fields.map((option, index) => (
            <div key={option.name} className="space-y-2">
              <FormField
                name={option.name}
                label={option.label}
                render={({ invalid: _invalid, ...field }) => (
                  <select
                    {...field}
                    className={controlClass}
                    disabled={!option.enabled || !option.data}
                    onChange={(event) => choose(index, event.target.value)}
                  >
                    <option value="">
                      {option.enabled && !option.data && !option.error
                        ? 'Loading…'
                        : `Choose ${option.label.toLowerCase()}`}
                    </option>
                    {option.data?.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}
              />
              {option.error && (
                <>
                  <Alert>{option.error}</Alert>
                  <Button variant="secondary" type="button" onClick={option.reload}>
                    Retry
                  </Button>
                </>
              )}
              {option.data?.length === 0 && (
                <p className="text-sm text-textMuted">There are no matching catalogue options.</p>
              )}
            </div>
          ))}
        </fieldset>
        <Alert>{action.error}</Alert>
        <Button
          type="submit"
          disabled={!ready || !form.formState.isValid || action.busy}
          loading={action.busy}
        >
          Continue
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={!ready || action.busy}
          onClick={() => void action.run(exit)}
        >
          Save draft
        </Button>
      </form>
    </FormProvider>
  );
}

export function DetailsForm(props: StepProps) {
  const { listing } = props.draft;
  const { form, ready, action, submit, saveDraft } = useDetailsFields(apiClient, storage, props);
  return (
    <div className="space-y-6">
      <FormProvider {...form}>
        <form id="vehicle-details" onSubmit={submit}>
          <fieldset className="grid gap-4 sm:grid-cols-2" disabled={!ready || action.busy}>
            <TextField<DetailsFields> name="mileage" label="Mileage (miles)" numeric="numeric" />
            <TextField<DetailsFields> name="owners" label="Number of owners" numeric="numeric" />
            <TextField<DetailsFields> name="firstRegistered" label="Date first registered" date />
            <FormField<DetailsFields>
              name="serviceHistory"
              label="Service history"
              render={({ invalid: _invalid, ...field }) => (
                <select {...field} className={controlClass}>
                  <option value="">Select service history</option>
                  {ServiceHistoryTypeSchema.options.map((item) => (
                    <option key={item} value={item}>
                      {item.toLowerCase()}
                    </option>
                  ))}
                </select>
              )}
            />
            <TextField<DetailsFields> name="keysCount" label="Number of keys" numeric="numeric" />
            <FormField<DetailsFields>
              name="tyreCondition"
              label="Tyre condition"
              render={({ invalid: _invalid, ...field }) => (
                <select {...field} className={controlClass}>
                  <option value="">Not supplied</option>
                  {TyreConditionSchema.options.map((value) => (
                    <option key={value} value={value}>
                      {TYRE_CONDITION_LABELS[value]}
                    </option>
                  ))}
                </select>
              )}
            />
            <TextField<DetailsFields> name="conditionNotes" label="Cosmetic condition" multiline />
            <TextField<DetailsFields>
              name="recentMaintenanceNotes"
              label="Recent maintenance"
              multiline
            />
            <TextField<DetailsFields>
              name="additionalNotes"
              label="Additional notes for buyers"
              multiline
            />
          </fieldset>
        </form>
      </FormProvider>
      <Accessories listing={listing} />
      <Alert>{action.error}</Alert>
      <div className="flex flex-wrap gap-3">
        <Button
          form="vehicle-details"
          type="submit"
          disabled={!ready || !form.formState.isValid || action.busy}
          loading={action.busy}
        >
          Continue
        </Button>
        <Button
          variant="secondary"
          disabled={!ready || action.busy}
          onClick={() => void saveDraft()}
        >
          Save draft
        </Button>
      </div>
    </div>
  );
}

function Accessories({ listing }: { listing: DraftState['listing'] }) {
  const a = useDraftAccessories(apiClient, storage, listing);
  const [selected, setSelected] = useState('');
  const items =
    a.options.data?.filter(
      (option) => !a.equipment.some((item) => item.equipmentId === option.id),
    ) ?? [];
  const form = a.modification.form;
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section className="space-y-3 rounded-lg border border-border p-4">
        <h2 className="font-semibold">Equipment</h2>
        {a.equipment.map((item) => (
          <div className="flex flex-wrap items-center justify-between gap-2" key={item.id}>
            <span>
              {a.options.data?.find((option) => option.id === item.equipmentId)?.name ??
                item.equipmentId}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={a.action.busy}
              onClick={() => void a.removeEquipment(item.id)}
            >
              Remove
            </Button>
          </div>
        ))}
        <label htmlFor="equipment-choice" className="block text-sm">
          Choose equipment
        </label>
        <div className="flex flex-wrap gap-2">
          <select
            id="equipment-choice"
            className={controlClass}
            value={items.some((item) => item.id === selected) ? selected : ''}
            onChange={(event) => setSelected(event.target.value)}
            disabled={!a.options.data || a.action.busy}
          >
            <option value="">Select equipment</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <Button
            variant="secondary"
            disabled={!items.some((item) => item.id === selected) || a.action.busy}
            onClick={() => void a.addEquipment(selected)}
          >
            Add
          </Button>
        </div>
        {a.options.error && (
          <>
            <Alert>{a.options.error}</Alert>
            <Button variant="secondary" onClick={a.options.reload}>
              Retry
            </Button>
          </>
        )}
      </section>
      <section className="space-y-3 rounded-lg border border-border p-4">
        <h2 className="font-semibold">Modifications</h2>
        {a.modifications.map((item) => (
          <div className="flex flex-wrap items-center justify-between gap-2" key={item.id}>
            <span>
              {[
                item.category.toLowerCase().replaceAll('_', ' '),
                item.brand,
                item.product,
                item.description,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={a.action.busy}
              onClick={() => void a.removeModification(item.id)}
            >
              Remove
            </Button>
          </div>
        ))}
        <FormProvider {...form}>
          <form onSubmit={a.addModification}>
            <fieldset className="space-y-3" disabled={!a.modification.ready || a.action.busy}>
              <FormField
                name="category"
                label="Category"
                render={({ invalid: _invalid, ...field }) => (
                  <select {...field} className={controlClass}>
                    {ModificationCategorySchema.options.map((option) => (
                      <option key={option} value={option}>
                        {option.toLowerCase().replaceAll('_', ' ')}
                      </option>
                    ))}
                  </select>
                )}
              />
              <TextField name="brand" label="Brand" />
              <TextField name="product" label="Product" />
              <TextField name="description" label="Modification description" multiline />
              <Button type="submit" variant="secondary" disabled={!form.formState.isValid}>
                Add modification
              </Button>
            </fieldset>
          </form>
        </FormProvider>
      </section>
      <Alert>{a.action.error}</Alert>
    </div>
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
      <form className="space-y-4" onSubmit={submit}>
        <Button
          type="button"
          variant="secondary"
          disabled={!ready || action.busy}
          onClick={requestGeneration}
        >
          {regenerate ? 'Regenerate advert' : 'Generate advert'}
        </Button>
        <fieldset disabled={!ready || action.busy} className="space-y-4">
          <TextField<AdvertFields> name="title" label="Advert title" />
          <TextField<AdvertFields> name="description" label="Advert description" multiline />
        </fieldset>
        <Completeness listingId={props.draft.listing.id} saved />
        <Alert>{action.error}</Alert>
        <Actions
          busy={action.busy}
          valid={ready && isValid}
          save={() => {
            if (ready) void saveDraft();
          }}
        />
      </form>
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
    <aside className="space-y-2 rounded-lg bg-surface p-4 text-sm" aria-label="Advert completeness">
      {data ? (
        <>
          <h2 className="font-semibold">
            {saved ? 'Saved advert completeness' : 'Advert completeness'} · {data.score}/100
          </h2>
          {!saved && (
            <ul className="list-disc space-y-1 pl-5">
              {data.items.map(({ field, status, message }) => (
                <li key={field}>
                  {status === 'OK' ? `${advertChecklistLabels[field] ?? field} complete` : message}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : !error ? (
        <p role="status">Checking advert completeness…</p>
      ) : null}
      {error && (
        <>
          <Alert>{error}</Alert>
          <Button type="button" variant="secondary" onClick={reload}>
            Retry completeness check
          </Button>
        </>
      )}
    </aside>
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
      <form className="space-y-4" onSubmit={submit}>
        <aside className="space-y-1 rounded-lg bg-surface p-4 text-sm" aria-live="polite">
          <h2 className="font-semibold">Estimated market range</h2>
          {assessment && range ? (
            <>
              {hasCandidatePrice && (
                <p>
                  <strong>{priceAssessmentLabels[assessment.assessment]}</strong>
                </p>
              )}
              <p>
                {range} based on {priceAssessmentBasis(assessment)}.
              </p>
              {recommended != null && <p>Recommended asking price {money(recommended, 'exact')}</p>}
            </>
          ) : (
            <p>
              {market.error
                ? 'Market data is currently unavailable.'
                : market.data
                  ? 'There are too few comparable listings to show a range.'
                  : 'Checking comparable listings…'}
            </p>
          )}
        </aside>
        <fieldset disabled={!ready || action.busy}>
          <TextField<PriceFields> name="price" label="Asking price (£)" numeric="decimal" />
        </fieldset>
        <Alert>{action.error}</Alert>
        <Actions
          busy={action.busy}
          valid={ready && form.formState.isValid}
          save={() => {
            if (ready) void saveDraft();
          }}
        />
      </form>
    </FormProvider>
  );
}
