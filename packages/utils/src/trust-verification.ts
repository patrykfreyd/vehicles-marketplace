export function isVerifiedVehicle(vehicle: {
  manualVerificationOverride: boolean | null;
  registrationVerified: boolean;
  mileageConsistencyFlag: boolean;
}) {
  return (
    vehicle.manualVerificationOverride ??
    (vehicle.registrationVerified && vehicle.mileageConsistencyFlag)
  );
}

export function isVerifiedSeller(seller: { emailVerified: boolean; phoneVerified: boolean }) {
  return seller.emailVerified && seller.phoneVerified;
}
