import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { SimplyurCheckoutClient } from "./SimplyurCheckoutClient";
import { isSimplyurCheckoutEnabled } from "@/lib/simplyur/checkout/enabled";
import { resolveSimplyurCheckoutBuyerEmail } from "@/lib/simplyur/checkout/session-buyer-email";
import { isSimplyurLocale, type SimplyurLocale } from "@/lib/simplyur/constants";
import { loadSimplyurKoreaProductByOptionIdCached } from "@/lib/simplyur/catalog/load-korea-catalog-cached";
import { simplyurCatalogLoadToViewState } from "@/lib/simplyur/catalog/product-http-view-state";

// REGRESSION-FREEZE[simplyur-product-detail-same-catalog-pipe]: checkout uses list cache — manifest
import { isSimplyurEximbayPrepUiEnabled } from "@/lib/simplyur/payments/eximbay-env";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ optionApiId?: string; failed?: string; buyerEmail?: string; rescode?: string }>;
};

export default async function SimplyurCheckoutPage({ params, searchParams }: Props) {
  const { locale: raw } = await params;
  if (!isSimplyurLocale(raw)) notFound();
  const locale = raw as SimplyurLocale;

  const q = await searchParams;
  const optionApiId = (q.optionApiId ?? "").trim();
  const paymentFailed = q.failed === "1" || Boolean((q.rescode ?? "").trim() && (q.rescode ?? "").trim() !== "0000");
  const paymentFailRescode = (q.rescode ?? "").trim();

  let initialProduct = null;
  let loaded: Awaited<ReturnType<typeof loadSimplyurKoreaProductByOptionIdCached>> | null = null;
  if (optionApiId) {
    loaded = await loadSimplyurKoreaProductByOptionIdCached(optionApiId, locale);
    if (loaded.ok) initialProduct = loaded.product;
  }
  // REGRESSION-FREEZE[simplyur-checkout-load-state-not-found]: pass load state — manifest
  const initialState = simplyurCatalogLoadToViewState(optionApiId, loaded);

  // REGRESSION-FREEZE[simplyur-checkout-session-email-prefill]: session email → checkout — manifest
  const session = await auth();
  const initialBuyerEmail = resolveSimplyurCheckoutBuyerEmail({
    sessionEmail: session?.user?.email,
    queryBuyerEmail: q.buyerEmail,
  });

  return (
    <SimplyurCheckoutClient
      optionApiId={optionApiId}
      initialProduct={initialProduct}
      initialState={initialState}
      initialBuyerEmail={initialBuyerEmail}
      paymentFailed={paymentFailed}
      paymentFailRescode={paymentFailRescode}
      checkoutEnabled={isSimplyurCheckoutEnabled()}
      eximbayPrepUi={isSimplyurEximbayPrepUiEnabled()}
    />
  );
}
