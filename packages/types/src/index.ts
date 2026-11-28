/**
 * Shared domain TS types, consumed by web/api/mobile without any build step
 * (see packages/tsconfig and the root README for how source-only packages
 * are resolved).
 *
 * Per plans/03-shared-types-validation.md §2: a schema is always written
 * once, in `@vehicles-marketplace/validation`; its type is re-exported from
 * here via `z.infer`, never hand-duplicated. That lets UI code import a
 * plain type without pulling `zod` itself into its dependency graph — every
 * import below is `import type`, so it's erased at compile time and adds no
 * runtime dependency on `validation` or `zod`.
 */
import type {
  ApiError,
  ApiHealthCheck,
  BodyStyle,
  ColourFamily,
  CurrentUser,
  Drivetrain,
  EquipmentSource,
  FuelType,
  HealthStatus,
  Listing,
  ListingStatus,
  Media,
  MediaCategory,
  MediaCoverage,
  MediaStatus,
  ModificationCategory,
  MoneyPence,
  PageRequest,
  PageResponse,
  SearchRequest,
  SearchResponse,
  SearchResult,
  SearchSort,
  SellerType,
  ServiceHistoryType,
  Transmission,
  Vehicle,
  WriteOffCategory,
} from '@vehicles-marketplace/validation';

export type {
  ApiError,
  ApiHealthCheck,
  BodyStyle,
  ColourFamily,
  CurrentUser,
  Drivetrain,
  EquipmentSource,
  FuelType,
  HealthStatus,
  Listing,
  ListingStatus,
  Media,
  MediaCategory,
  MediaCoverage,
  MediaStatus,
  ModificationCategory,
  MoneyPence,
  PageRequest,
  PageResponse,
  SearchRequest,
  SearchResponse,
  SearchResult,
  SearchSort,
  SellerType,
  ServiceHistoryType,
  Transmission,
  Vehicle,
  WriteOffCategory,
};

/**
 * Branded string ID so different entity IDs can't be swapped by accident
 * (e.g. passing a `DerivativeId` where a `VehicleId` is expected). Each
 * owning plan adds its own `type FooId = Id<'Foo'>` alias when it
 * introduces that entity — see plans/03-shared-types-validation.md §5.
 */
export type Id<Brand extends string> = string & { readonly __brand: Brand };

export type {
  AiSearchFilter,
  AiMessageRequest,
  AiMessageResponse,
  CarFinderCriteria,
  CarRecommendation,
} from '@vehicles-marketplace/validation';

// Plan 07 (Auth) — the entities this plan introduces.
export type UserId = Id<'User'>;
export type SellerProfileId = Id<'SellerProfile'>;

// Plan 11 (Vehicle & Listing Data Model) — the entities this plan introduces.
export type VehicleId = Id<'Vehicle'>;
export type ListingId = Id<'Listing'>;

// Plan 12 (Image Upload & Processing Pipeline) — the entity this plan introduces.
export type MediaId = Id<'Media'>;
export type { VehicleDetailResponse, MotTest } from '@vehicles-marketplace/validation';
export type {
  DiscoverTab,
  DiscoverRequest,
  DiscoverResponse,
  DiscoverCard,
  SavedState,
  SavedStatesRequest,
  SavedStatesResponse,
} from '@vehicles-marketplace/validation';
export type LikeId = Id<'Like'>;
export type WatchlistId = Id<'Watchlist'>;
