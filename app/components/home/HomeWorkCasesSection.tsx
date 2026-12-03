import {
  HOME_WORK_CASES,
  HOME_WORK_CASES_HEADING,
  HOME_WORK_CASES_SUBTITLE,
  type HomeWorkCaseKind,
} from '@/lib/home-work-cases'
import { SITE_CONTENT_CLASS } from '@/lib/site-content-layout'

const KIND_CLASS: Record<HomeWorkCaseKind, string> = {
  '공공기관 연수':
    'inline-flex rounded-full bg-bt-text-navy px-2.5 py-0.5 text-[11px] font-semibold tracking-tight text-white sm:text-xs',
  '언론사 취재':
    'inline-flex rounded-full bg-slate-700 px-2.5 py-0.5 text-[11px] font-semibold tracking-tight text-white sm:text-xs',
  '일정 안내':
    'inline-flex rounded-full border border-bt-border-soft bg-white px-2.5 py-0.5 text-[11px] font-semibold tracking-tight text-bt-text-navy sm:text-xs',
}

export default function HomeWorkCasesSection({ oceanWarm = false }: { oceanWarm?: boolean }) {
  return (
    <section
      id="work-cases"
      aria-labelledby="home-work-cases-heading"
      className={
        oceanWarm
          ? 'border-t border-[var(--bt-ow-border)] bg-white py-10 sm:py-12'
          : 'border-t border-bt-border-soft/60 bg-white py-10 sm:py-12'
      }
    >
      <div className={`mx-auto max-w-6xl ${SITE_CONTENT_CLASS}`}>
        <h2
          id="home-work-cases-heading"
          className={
            oceanWarm
              ? 'ow-live-section-title text-center text-xl tracking-tight sm:text-2xl'
              : 'text-center text-xl font-bold tracking-tight text-bt-text-navy sm:text-2xl'
          }
        >
          {HOME_WORK_CASES_HEADING}
        </h2>
        <p
          className={
            oceanWarm
              ? 'ow-live-section-body mx-auto mt-2 max-w-2xl text-center text-sm'
              : 'mx-auto mt-2 max-w-2xl text-center text-sm text-bt-text-muted-lavender'
          }
        >
          {HOME_WORK_CASES_SUBTITLE}
        </p>
        <ul className="mt-8 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 sm:gap-4 lg:grid-cols-2">
          {HOME_WORK_CASES.map((item) => (
            <li
              key={item.id}
              className={
                oceanWarm
                  ? 'rounded-xl border border-[var(--bt-ow-border)] bg-[var(--bt-ow-sand-soft)]/40 px-4 py-4 sm:px-5'
                  : 'rounded-xl border border-bt-border-soft/80 bg-bt-bg-lavender-soft/40 px-4 py-4 sm:px-5'
              }
            >
              <p className={KIND_CLASS[item.kind]}>{item.kind}</p>
              <p
                className={
                  oceanWarm
                    ? 'ow-live-section-body mt-2.5 text-[15px] leading-relaxed text-[var(--bt-ow-ink-title)] sm:text-base'
                    : 'mt-2.5 text-[15px] leading-relaxed text-bt-text-navy sm:text-base'
                }
              >
                {item.text}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
