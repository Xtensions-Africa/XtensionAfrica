// Student price applies only to a *verified student account* on a service that has one.
export function priceFor(service, account) {
  const eligible = account?.type === "student" && !!account.student_verified_at && service.student_price_p != null;
  const price_p = eligible ? service.student_price_p : service.price_p;
  // Shown to unverified students as "verify to save".
  const verifyToSave_p = account?.type === "student" && !account.student_verified_at && service.student_price_p != null
    ? service.price_p - service.student_price_p : 0;
  return { price_p, basis: eligible ? "student" : "standard", verifyToSave_p };
}

export const depositFor = (price_p, pct) => Math.round((price_p * pct) / 100);
