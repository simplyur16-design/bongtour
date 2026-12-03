import HomeReviewsGridClient from '@/app/components/home/HomeReviewsGridClient'
import { getHomeFirstPageDraftReviews } from '@/lib/home-first-page-reviews-draft'
import { SITE_CONTENT_CLASS } from '@/lib/site-content-layout'

/**
 * 시안 브랜치: 첫 화면 후기는 로컬 드래프트(신규 10 + 다듬은 유지 6)를 쓴다.
 * DB에 쓰지 않으며, 숨긴 기존 후기는 이 목록에 포함하지 않는다.
 */
export default async function CustomerReviewsSection({ oceanWarm = false }: { oceanWarm?: boolean }) {
  const packageReviews = getHomeFirstPageDraftReviews()
  const groupReviews: typeof packageReviews = []
  if (packageReviews.length === 0 && groupReviews.length === 0) return null

  return (
    <section
      aria-labelledby="home-customer-reviews-heading"
      className={
        oceanWarm
          ? 'ow-live-reviews border-t border-[var(--bt-ow-border)] bg-[var(--bt-ow-sand-soft)] py-10 sm:py-12'
          : 'border-t border-bt-border-soft/60 bg-gradient-to-b from-bt-bg-lavender-soft via-bt-bg-lavender/45 to-bt-bg-lavender/55 py-10 sm:py-12'
      }
    >
      <div className={`mx-auto max-w-6xl ${SITE_CONTENT_CLASS}`}>
        <h2
          id="home-customer-reviews-heading"
          className={
            oceanWarm
              ? 'ow-live-section-title text-center text-xl tracking-tight sm:text-2xl'
              : 'text-center text-xl font-bold tracking-tight text-bt-text-navy sm:text-2xl'
          }
        >
          고객 후기
        </h2>
        <p
          className={
            oceanWarm
              ? 'ow-live-section-body mx-auto mt-2 max-w-2xl text-center text-sm'
              : 'mx-auto mt-2 max-w-2xl text-center text-sm text-bt-text-muted-lavender'
          }
        >
          해외 여행을 다녀오신 고객님의 의견입니다.
        </p>

        {packageReviews.length > 0 ? (
          <div className="mt-10">
            <HomeReviewsGridClient reviews={packageReviews} oceanWarm={oceanWarm} />
          </div>
        ) : null}

        {groupReviews.length > 0 ? (
          <div
            className={
              packageReviews.length > 0
                ? oceanWarm
                  ? 'mt-12 border-t border-[var(--bt-ow-border)] pt-10'
                  : 'mt-12 border-t border-bt-border-soft/50 pt-10'
                : 'mt-10'
            }
          >
            <h3
              className={
                oceanWarm
                  ? 'text-center text-base font-semibold text-[var(--bt-ow-ink-title)] sm:text-lg'
                  : 'text-center text-base font-semibold text-bt-text-navy sm:text-lg'
              }
            >
              모임여행 후기
            </h3>
            <p
              className={
                oceanWarm
                  ? 'ow-live-section-body mt-1 text-center text-xs sm:text-sm'
                  : 'mt-1 text-center text-xs text-bt-text-muted-lavender sm:text-sm'
              }
            >
              단체·협회·산악회·시니어·동문 모임 등
            </p>
            <div className="mt-6">
              <HomeReviewsGridClient reviews={groupReviews} oceanWarm={oceanWarm} />
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}
