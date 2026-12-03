import type { BongsimProductDetailV1 } from "@/lib/bongsim/contracts/product-detail.v1";
import { ProductDetailPoliciesV1 } from "@/components/bongsim/detail-v1/ProductDetailPoliciesV1";
import { ProductDetailSpecsV1 } from "@/components/bongsim/detail-v1/ProductDetailSpecsV1";
import { ProductDetailStickyBarV1 } from "@/components/bongsim/detail-v1/ProductDetailStickyBarV1";
import { ProductDetailSummaryV1 } from "@/components/bongsim/detail-v1/ProductDetailSummaryV1";
import { ProductDetailUsageV1 } from "@/components/bongsim/detail-v1/ProductDetailUsageV1";
import { MobileDetailsFold } from "@/components/bongsim/esim/MobileDetailsFold";
import {
  shouldShowBadge,
  type KycLabelDistribution,
} from "@/lib/bongsim/esim/kyc-required";

export function ProductDetailV1View({
  detail,
  kycDistribution,
}: {
  detail: BongsimProductDetailV1;
  kycDistribution: KycLabelDistribution;
}) {
  if (detail.schema !== "bongsim.product_detail.v1") {
    return null;
  }

  const kycBadge = shouldShowBadge(
    { flags: { kyc: detail.usage.kyc_flag_raw }, plan_name: detail.summary.plan_name },
    kycDistribution,
  );
  return (
    <div>
      <ProductDetailSummaryV1
        summary={detail.summary}
        kycBadge={kycBadge}
        qosRaw={detail.specs.qos_raw}
      />
      <div className="md:hidden" data-esim-buy-mobile>
        <ProductDetailStickyBarV1 sticky={detail.sticky} />
      </div>
      <div className="pb-32 pr-20 md:hidden md:pb-0 md:pr-0">
        <MobileDetailsFold title="요금·망 정보" openLabel="더보기" alwaysFolded>
          <ProductDetailSpecsV1 specs={detail.specs} />
        </MobileDetailsFold>
        <MobileDetailsFold title="사용·활성화" openLabel="더보기" alwaysFolded>
          <ProductDetailUsageV1 usage={detail.usage} />
        </MobileDetailsFold>
        <MobileDetailsFold title="환불·유의·운영 정책" openLabel="더보기" alwaysFolded>
          <ProductDetailPoliciesV1 policies={detail.policies} />
        </MobileDetailsFold>
      </div>
      <div className="hidden md:block">
        <ProductDetailSpecsV1 specs={detail.specs} />
        <ProductDetailUsageV1 usage={detail.usage} />
        <ProductDetailPoliciesV1 policies={detail.policies} />
        <ProductDetailStickyBarV1 sticky={detail.sticky} />
      </div>
    </div>
  );
}
