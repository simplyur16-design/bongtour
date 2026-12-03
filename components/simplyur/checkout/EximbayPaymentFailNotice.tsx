import type { EximbayCustomerLocale } from "@/lib/payment/eximbay-error-messages";
import { getEximbayCustomerErrorView } from "@/lib/payment/eximbay-error-messages";

type Props = {
  rescode?: string | null;
  locale: EximbayCustomerLocale;
  title?: string;
  className?: string;
};

/** Display-only failure reason. Does not initiate or retry a payment. */
export function EximbayPaymentFailNotice({ rescode, locale, title, className }: Props) {
  const view = getEximbayCustomerErrorView(rescode, locale);
  return (
    <div
      className={
        className ??
        "rounded-2xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-950"
      }
      data-eximbay-fail-notice=""
      data-rescode={view.code ?? ""}
      data-known={view.known ? "1" : "0"}
    >
      {title ? <p className="text-base font-semibold text-red-900">{title}</p> : null}
      <p className={title ? "mt-2 leading-relaxed" : "leading-relaxed"}>{view.message}</p>
      {view.codeLabel ? (
        <p className="mt-2 text-xs text-red-800/80">{view.codeLabel}</p>
      ) : null}
      <p className="mt-3 text-sm">
        <a href={view.support.href} className="font-semibold underline underline-offset-2">
          {view.support.label}
        </a>
      </p>
    </div>
  );
}
