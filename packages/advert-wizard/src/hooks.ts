import { zodResolver } from '@hookform/resolvers/zod';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm, useWatch, type DefaultValues, type FieldValues } from 'react-hook-form';
import { type z } from 'zod';
import type { Track } from '@vehicles-marketplace/api-client';
import {
  ADVERT_STEPS,
  AdvertStepSchema,
  DraftAdvertSchema,
  DraftDetailsSchema,
  DraftModificationSchema,
  DraftPriceSchema,
  DraftStateSchema,
  DraftVehicleSelectionSchema,
  VehicleEquipmentItemSchema,
  VehicleModificationItemSchema,
  type AdvertStep,
  type DraftOptionsQuery,
  type DraftState,
  type Listing,
} from '@vehicles-marketplace/validation';
import {
  advertPatch,
  checked,
  detailsDefaults,
  draftOptions,
  draftPriceGuidance,
  errorMessage,
  generateAdvert,
  listingCompleteness,
  listingDetail,
  pricePatch,
  relatedPhotos,
  saveDetails,
  saveListing,
  type AdvertFields,
  type WizardApi,
} from './api';

export interface DraftStorage {
  read: (key: string) => string | null | Promise<string | null>;
  write: (key: string, value: string) => void | Promise<void>;
  remove: (key: string) => void | Promise<void>;
}

export interface WizardStepProps {
  draft: DraftState;
  proceed: () => Promise<void>;
  exit: () => Promise<void>;
  track?: Track;
}

export function useAdvertStepTracking(
  track: Track,
  listingId: string,
  step: AdvertStep | undefined,
) {
  const current = useRef<{ step: AdvertStep; started: boolean; completed: boolean } | undefined>(
    undefined,
  );
  const begin = useCallback(() => {
    if (!step) return;
    const visit = { step, started: false, completed: false };
    current.current = visit;
    void Promise.resolve().then(() => {
      if (current.current !== visit) return;
      visit.started = true;
      track('ADVERT_STEP_STARTED', { listingId, properties: { step } });
    });
    return () => {
      if (visit.started && !visit.completed)
        track('ADVERT_ABANDONED', { listingId, properties: { step } });
      if (current.current === visit) current.current = undefined;
    };
  }, [listingId, step, track]);
  function complete() {
    const visit = current.current;
    if (!visit || visit.step !== step || visit.completed) return;
    visit.completed = true;
    track('ADVERT_STEP_COMPLETED', { listingId, properties: { step: visit.step } });
  }
  return { begin, complete };
}

const draftKey = (id: string, part: string) => `advert-draft:${id}:${part}`;

export function useWizardResource<T>(
  load: (signal: AbortSignal) => Promise<T>,
  enabled = true,
  delayMs = 0,
) {
  const [result, setResult] = useState<{ load: typeof load; data?: T; error?: string }>();
  const [counter, setCounter] = useState(0);
  const reload = useCallback(() => {
    setResult((previous) => (previous?.error ? { ...previous, error: '' } : previous));
    setCounter((previous) => previous + 1);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const start = () => {
      void load(controller.signal).then(
        (data) => {
          if (!controller.signal.aborted) setResult({ load, data });
        },
        (reason: unknown) => {
          if (!controller.signal.aborted)
            setResult((previous) => ({
              load,
              data: previous?.load === load ? previous.data : undefined,
              error: errorMessage(reason),
            }));
        },
      );
    };
    const timer = delayMs ? setTimeout(start, delayMs) : undefined;
    if (!delayMs) start();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, enabled, delayMs, counter]);
  return {
    data: enabled && result?.load === load ? result.data : undefined,
    error: enabled && result?.load === load ? (result.error ?? '') : '',
    reload,
  };
}

export function useWizardAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { run, busy, error, clearError: () => setError('') };
}

export function useAdvertWizard(
  api: WizardApi,
  id: string,
  segment: string | undefined,
  storage: DraftStorage,
) {
  const path = { id };
  const load = useCallback(
    async (signal: AbortSignal) =>
      DraftStateSchema.parse(
        checked(
          await api.GET('/api/v1/listings/{id}/wizard', { params: { path: { id } }, signal }),
        ),
      ),
    [api, id],
  );
  const draft = useWizardResource(load);
  const resume = useWizardResource(
    useCallback(
      async () =>
        AdvertStepSchema.safeParse(await storage.read(draftKey(id, 'position'))).data ?? null,
      [id, storage],
    ),
    !AdvertStepSchema.safeParse(segment).success,
  );
  const requested = AdvertStepSchema.safeParse(segment).data ?? resume.data ?? undefined;
  const available = draft.data?.step;
  const step =
    available &&
    (requested && ADVERT_STEPS.indexOf(requested) <= ADVERT_STEPS.indexOf(available)
      ? requested
      : available);

  const remember = useCallback(
    (at: AdvertStep) =>
      Promise.resolve()
        .then(() => storage.write(draftKey(id, 'position'), at))
        .catch(() => {}),
    [id, storage],
  );
  async function complete(at: AdvertStep) {
    return DraftStateSchema.parse(
      checked(
        await api.PATCH('/api/v1/listings/{id}/wizard', { params: { path }, body: { step: at } }),
      ),
    );
  }
  async function publish() {
    checked(
      await api.POST('/api/v1/listings/{id}/status', {
        params: { path },
        body: { status: 'LIVE' },
      }),
    );
    await clearDraftStorage(storage, id);
  }
  return {
    ...draft,
    step,
    ready: Boolean(
      available &&
      (AdvertStepSchema.safeParse(segment).success || resume.data !== undefined || resume.error),
    ),
    complete,
    publish,
    remember,
  };
}

export async function clearDraftStorage(storage: DraftStorage, id: string) {
  await Promise.allSettled(
    [...ADVERT_STEPS, 'position', 'modification'].map(async (key) =>
      storage.remove(draftKey(id, key)),
    ),
  );
}

export async function discardDraft(api: WizardApi, storage: DraftStorage, id: string) {
  checked(await api.DELETE('/api/v1/listings/{id}', { params: { path: { id } } }));
  await clearDraftStorage(storage, id);
}

export function useDraftForm<T extends FieldValues>(
  schema: z.ZodType<T, T>,
  defaults: DefaultValues<T>,
  storage: DraftStorage,
  id: string,
  step: string,
) {
  const initial = useRef(defaults);
  const [ready, setReady] = useState(false);
  const key = draftKey(id, step);
  const form = useForm<T>({
    defaultValues: defaults,
    resolver: zodResolver(schema),
    mode: 'onChange',
  });
  const { reset, trigger, subscribe, getValues } = form;
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = await storage.read(key);
        if (active && saved) {
          const values: unknown = JSON.parse(saved);
          if (values && typeof values === 'object') reset({ ...initial.current, ...values } as T);
        }
      } catch {
        // Server-saved values remain available if device storage is unavailable.
      }
      if (!active) return;
      await trigger();
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [key, reset, storage, trigger]);
  useEffect(() => {
    if (!ready) return;
    return subscribe({
      formState: { values: true },
      callback: ({ values }) => {
        void (async () => storage.write(key, JSON.stringify(values)))().catch(() => {});
      },
    });
  }, [key, ready, storage, subscribe]);
  const forget = () =>
    Promise.resolve()
      .then(() => storage.remove(key))
      .catch(() => {});
  const keep = () => Promise.resolve().then(() => storage.write(key, JSON.stringify(getValues())));
  return { form, ready, forget, keep };
}

function useEditableStep<T extends FieldValues>(
  storage: DraftStorage,
  { draft, proceed, exit }: WizardStepProps,
  step: AdvertStep,
  schema: z.ZodType<T, T>,
  defaults: DefaultValues<T>,
  save: (values: T) => Promise<void>,
) {
  const { form, ready, forget, keep } = useDraftForm(
    schema,
    defaults,
    storage,
    draft.listing.id,
    step,
  );
  const action = useWizardAction();
  const submit = form.handleSubmit((values) =>
    action.run(async () => {
      await save(values);
      await proceed();
      await forget();
    }),
  );
  const saveDraft = () =>
    action.run(async () => {
      const values = form.getValues();
      await save(values);
      if (schema.safeParse(values).success) await forget();
      else await keep().catch(() => {});
      await exit();
    });
  return { form, ready, action, submit, saveDraft };
}

export function useDetailsFields(api: WizardApi, storage: DraftStorage, props: WizardStepProps) {
  return useEditableStep(
    storage,
    props,
    'details',
    DraftDetailsSchema,
    detailsDefaults(props.draft),
    (values) => saveDetails(api, props.draft.listing.vehicleId, values),
  );
}

export function useAdvertFields(
  api: WizardApi,
  storage: DraftStorage,
  props: WizardStepProps,
  notifyError: (message: string) => void,
) {
  const { id, title, description } = props.draft.listing;
  const [generated, setGenerated] = useState<AdvertFields>();
  const baseline = generated ?? props.draft.lastGeneratedAdvert;
  const editable = useEditableStep(
    storage,
    props,
    'advert',
    DraftAdvertSchema,
    { title: title ?? '', description: description ?? '' },
    async (values) => {
      const patch = advertPatch(values);
      await saveListing(api, id, patch);
      if (baseline && patch.title === baseline.title && patch.description === baseline.description)
        props.track?.('AI_ADVERT_ACCEPTED', {
          listingId: id,
          vehicleId: props.draft.listing.vehicleId,
        });
    },
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const regenerate = Boolean(baseline);
  const { action, form } = editable;

  function generate() {
    setConfirmOpen(false);
    return action.run(async () => {
      try {
        const copy = await generateAdvert(api, id, regenerate);
        props.track?.(regenerate ? 'AI_ADVERT_REGENERATED' : 'AI_ADVERT_GENERATED', {
          listingId: id,
          vehicleId: props.draft.listing.vehicleId,
        });
        setGenerated(copy);
        form.setValues(copy);
        await form.trigger();
      } catch (error) {
        notifyError(errorMessage(error));
      }
    });
  }

  function requestGeneration() {
    const current = form.getValues();
    const populated = Boolean(current.title.trim() || current.description.trim());
    const modified =
      populated &&
      (!baseline ||
        current.title !== baseline.title ||
        current.description !== baseline.description);
    if (modified) setConfirmOpen(true);
    else void generate();
  }
  return { ...editable, regenerate, requestGeneration, generate, confirmOpen, setConfirmOpen };
}

export function useDraftCompleteness(api: WizardApi, id: string) {
  return useWizardResource(
    useCallback((signal) => listingCompleteness(api, id, signal), [api, id]),
  );
}

export function usePriceFields(api: WizardApi, storage: DraftStorage, props: WizardStepProps) {
  const { id, vehicleId, pricePence } = props.draft.listing;
  const editable = useEditableStep(
    storage,
    props,
    'price',
    DraftPriceSchema,
    { price: pricePence ? (pricePence / 100).toFixed(2) : '' },
    (values) => saveListing(api, id, pricePatch(values)),
  );
  const price = useWatch({ control: editable.form.control, name: 'price' });
  const candidatePricePence = pricePatch({ price }).pricePence;
  const load = useCallback(
    (signal: AbortSignal) => draftPriceGuidance(api, id, vehicleId, candidatePricePence, signal),
    [api, id, vehicleId, candidatePricePence],
  );
  const market = useWizardResource(
    load,
    editable.ready,
    candidatePricePence === undefined ? 0 : 250,
  );
  return { ...editable, market, hasCandidatePrice: candidatePricePence !== undefined };
}

export function useCatalogueOptions(
  api: WizardApi,
  kind: DraftOptionsQuery['kind'],
  parentId?: string,
) {
  return useWizardResource(
    useCallback((signal) => draftOptions(api, { kind, parentId }, signal), [api, kind, parentId]),
    kind === 'make' || kind === 'equipment' || Boolean(parentId),
  );
}

export function useDraftPhotos(api: WizardApi, id: string) {
  const result = useWizardResource(
    useCallback((signal) => relatedPhotos(api, id, signal), [api, id]),
  );
  const needsPolling = result.data?.media.some((photo) =>
    ['PENDING', 'PROCESSING'].includes(photo.status),
  );
  const { data, error, reload } = result;
  useEffect(() => {
    if (!needsPolling || error) return;
    const timer = setTimeout(reload, 2500);
    return () => clearTimeout(timer);
  }, [data, error, needsPolling, reload]);
  return result;
}

export function useDraftDetail(api: WizardApi, id: string) {
  return useWizardResource(useCallback((signal) => listingDetail(api, id, signal), [api, id]));
}

export function draftTitle(listing: Listing) {
  return listing.title || listing.vehicle.registration || 'Unconfirmed vehicle';
}

export function useManualVehicle(api: WizardApi, storage: DraftStorage, listing: Listing) {
  const draft = useDraftForm(
    DraftVehicleSelectionSchema,
    {
      registration: listing.vehicle.registration,
      makeId: '',
      modelId: '',
      generationId: '',
      derivativeId: '',
    },
    storage,
    listing.id,
    'vehicle',
  );
  const { control, setValue } = draft.form;
  const [make, model, generation] = useWatch({
    control,
    name: ['makeId', 'modelId', 'generationId'],
  });
  const makes = useCatalogueOptions(api, 'make');
  const models = useCatalogueOptions(api, 'model', make);
  const generations = useCatalogueOptions(api, 'generation', model);
  const derivatives = useCatalogueOptions(api, 'derivative', generation);
  const fields = [
    { name: 'makeId', label: 'Make', enabled: true, ...makes },
    { name: 'modelId', label: 'Model', enabled: !!make, ...models },
    { name: 'generationId', label: 'Generation', enabled: !!model, ...generations },
    { name: 'derivativeId', label: 'Derivative', enabled: !!generation, ...derivatives },
  ] as const;
  function choose(index: number, value: string) {
    for (const field of fields.slice(index + 1)) setValue(field.name, '', { shouldValidate: true });
    setValue(fields[index]!.name, value, { shouldValidate: true, shouldDirty: true });
  }
  return { ...draft, fields, choose };
}

export function useDraftAccessories(api: WizardApi, storage: DraftStorage, listing: Listing) {
  const { vehicle } = listing;
  const [equipment, setEquipment] = useState(vehicle.equipment);
  const [modifications, setModifications] = useState(vehicle.modifications);
  const options = useCatalogueOptions(api, 'equipment');
  const action = useWizardAction();
  const modification = useDraftForm<z.infer<typeof DraftModificationSchema>>(
    DraftModificationSchema,
    { category: 'OTHER', brand: '', product: '', description: '' },
    storage,
    listing.id,
    'modification',
  );
  const path = { id: vehicle.id };
  function addEquipment(equipmentId: string) {
    return action.run(async () => {
      const item = VehicleEquipmentItemSchema.parse(
        checked(
          await api.POST('/api/v1/vehicles/{id}/equipment', {
            params: { path },
            body: { equipmentId, source: 'SELLER_DECLARED' },
          }),
        ),
      );
      setEquipment((previous) => [...previous, item]);
    });
  }
  function removeEquipment(eqId: string) {
    return action.run(async () => {
      checked(
        await api.DELETE('/api/v1/vehicles/{id}/equipment/{eqId}', {
          params: { path: { ...path, eqId } },
        }),
      );
      setEquipment((previous) => previous.filter((item) => item.id !== eqId));
    });
  }
  const addModification = modification.form.handleSubmit((fields) =>
    action.run(async () => {
      const item = VehicleModificationItemSchema.parse(
        checked(
          await api.POST('/api/v1/vehicles/{id}/modifications', {
            params: { path },
            body: {
              category: fields.category,
              brand: fields.brand || undefined,
              product: fields.product || undefined,
              description: fields.description || undefined,
            },
          }),
        ),
      );
      setModifications((previous) => [...previous, item]);
      modification.form.reset({ category: 'OTHER', brand: '', product: '', description: '' });
      await modification.forget();
    }),
  );
  function removeModification(modId: string) {
    return action.run(async () => {
      checked(
        await api.DELETE('/api/v1/vehicles/{id}/modifications/{modId}', {
          params: { path: { ...path, modId } },
        }),
      );
      setModifications((previous) => previous.filter((item) => item.id !== modId));
    });
  }
  return {
    equipment,
    modifications,
    options,
    action,
    modification,
    addEquipment,
    removeEquipment,
    addModification,
    removeModification,
  };
}
